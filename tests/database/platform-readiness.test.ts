import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { TRACKING_SCHEMA } from "../../scripts/db/runner.ts";
import {
  asActor,
  failureOf,
  lockSchemas,
  openDatabase,
  OUTSIDER,
  prepareSchema,
  useSchema,
} from "./stack-support.ts";

/**
 * The hosted readiness question (free hosting, migration 20261088, NFR4.9): `platform_readiness()` tells a signed-out
 * or signed-in caller whether the migrations reached the schema, as one boolean and nothing else. The fixed list of
 * must-have tests for a database rule, on a worker schema only (the main data is never touched):
 *
 * - allowed: anon and authenticated get `true` after the migrations;
 * - refused: neither can read the runner's record directly, and the service role and everyone else cannot call it;
 * - out of reach: the answer is one boolean column, never a row, a file name or a count;
 * - outdated screen: not applicable. The function takes no input and no version, so there is no stale value a caller
 *   could send; the test below states that by checking the function has no arguments;
 * - repeated click: two calls in a row both answer `true` and change nothing;
 * - two people at once: ten parallel calls all succeed while another connection holds the runner's record in a mode
 *   that blocks every row lock, which proves the function locks no row.
 */
const SCHEMA = "worker_2";

describe(`platform readiness in ${SCHEMA}`, () => {
  let db: pg.Client;

  before(async () => {
    db = await openDatabase();
    await lockSchemas(db, [SCHEMA]);
    await prepareSchema(db, SCHEMA);
    await useSchema(db, SCHEMA);
  });
  after(async () => {
    await db.end();
  });

  const ask = async (client: pg.Client, role: "anon" | "authenticated") =>
    (
      await asActor(
        client,
        SCHEMA,
        role === "anon" ? { role } : { role, account: OUTSIDER, session: null },
        () => client.query("select platform_readiness() as ready"),
      )
    ).rows;

  const recordCount = async () =>
    Number(
      (
        await db.query(
          `select count(*)::int as n from ${TRACKING_SCHEMA}.applied_migrations where schema_name = $1`,
          [SCHEMA],
        )
      ).rows[0].n,
    );

  it("allowed: answers true to a signed-out and a signed-in caller once the migrations are applied", async () => {
    assert.deepEqual(await ask(db, "anon"), [{ ready: true }]);
    assert.deepEqual(await ask(db, "authenticated"), [{ ready: true }]);
  });

  it("refused: the runner's record stays unreadable, and only anon and authenticated may call the function", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      const error = await failureOf(() =>
        asActor(db, SCHEMA, { role }, () =>
          db.query(`select filename from ${TRACKING_SCHEMA}.applied_migrations`),
        ),
      );
      assert.equal(error?.code, "42501", role);
    }
    const rights = (
      await db.query(
        `select has_function_privilege('anon', p.oid, 'execute') as anon,
                has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
                has_function_privilege('service_role', p.oid, 'execute') as service_role,
                has_function_privilege('public', p.oid, 'execute') as everyone,
                p.prosecdef as definer
           from pg_proc p
          where p.proname = 'platform_readiness' and p.pronamespace = current_schema()::regnamespace`,
      )
    ).rows;
    assert.deepEqual(rights, [
      { anon: true, authenticated: true, service_role: false, everyone: false, definer: true },
    ]);
  });

  it("out of reach: the answer is one boolean, with no file name, row or count", async () => {
    const result = await asActor(db, SCHEMA, { role: "anon" }, () =>
      db.query("select * from platform_readiness()"),
    );
    assert.equal(result.rows.length, 1);
    assert.deepEqual(
      result.fields.map((field) => field.name),
      ["platform_readiness"],
    );
    assert.equal(typeof result.rows[0].platform_readiness, "boolean");
    const text = JSON.stringify(result.rows);
    assert.doesNotMatch(text, /\.sql|20261/);
    const shape = (
      await db.query(
        `select p.prorettype::regtype::text as returns, p.proretset as set_returning, p.pronargs as arguments
           from pg_proc p
          where p.proname = 'platform_readiness' and p.pronamespace = current_schema()::regnamespace`,
      )
    ).rows[0];
    // Outdated screen is not applicable: no argument means no version or stale value can be sent.
    assert.deepEqual(shape, { returns: "boolean", set_returning: false, arguments: 0 });
  });

  it("repeated click: two calls in a row both answer true and change nothing", async () => {
    const before = await recordCount();
    assert.ok(before > 0);
    assert.deepEqual(await ask(db, "anon"), [{ ready: true }]);
    assert.deepEqual(await ask(db, "anon"), [{ ready: true }]);
    assert.equal(await recordCount(), before);
  });

  it("two people at once: ten parallel calls all succeed and lock no row", async () => {
    const holder = await openDatabase();
    const callers = await Promise.all(Array.from({ length: 10 }, () => openDatabase()));
    try {
      await holder.query("begin");
      // EXCLUSIVE allows plain reads but blocks every row lock: a call that locked a row would wait and time out.
      await holder.query(`lock table ${TRACKING_SCHEMA}.applied_migrations in exclusive mode`);
      const answers = await Promise.all(
        callers.map(async (client) => {
          await client.query("set statement_timeout to '3s'");
          return ask(client, "anon");
        }),
      );
      assert.deepEqual(
        answers,
        callers.map(() => [{ ready: true }]),
      );
    } finally {
      await holder.query("rollback").catch(() => undefined);
      await holder.end();
      await Promise.all(callers.map((client) => client.end()));
    }
  });
});
