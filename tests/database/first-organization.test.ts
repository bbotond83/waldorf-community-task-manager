import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import { resetWorkerData } from "../../scripts/db/worker.ts";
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
 * The first organization of a hosted database (free hosting, migration 20261089, FR8.2). The fixed list of must-have
 * tests for a database rule, on a worker schema only (the main data is never touched):
 *
 * - allowed: the operator (schema owner) creates the organization in an empty database;
 * - refused: no application role, the service role included, may call it, and a blank or too long name is refused;
 * - out of reach: with an organization present, another name creates and changes nothing;
 * - outdated screen: a late run with an old or mistyped name is that same refusal;
 * - repeated click: the same name again answers with the same organization and adds no row;
 * - two people at once: parallel calls create exactly one organization.
 */
const SCHEMA = "worker_2";
const NAME = "Invented Test School";

describe(`first organization in ${SCHEMA}`, () => {
  let db: pg.Client;

  before(async () => {
    db = await openDatabase();
    await lockSchemas(db, [SCHEMA]);
    await prepareSchema(db, SCHEMA);
  });
  beforeEach(async () => {
    await resetWorkerData(db, SCHEMA);
    await useSchema(db, SCHEMA);
    await db.query("delete from organizations");
  });
  after(async () => {
    await resetWorkerData(db, SCHEMA);
    await db.end();
  });

  type Envelope = { state: string; reference: string | null; code: string | null };
  const ensure = async (name: string | null, client: pg.Client = db): Promise<Envelope> =>
    (await client.query("select operator_first_organization($1) as result", [name])).rows[0].result;
  const names = async () =>
    (await db.query("select name from organizations order by name")).rows.map((row) => row.name);

  it("allowed: the operator creates the organization in an empty database", async () => {
    const answer = await ensure(`  ${NAME}  `);
    assert.equal(answer.state, "success");
    assert.ok(answer.reference);
    assert.deepEqual(await names(), [NAME]);
  });

  it("refused: no application role may call it, and a blank or too long name creates nothing", async () => {
    for (const role of ["anon", "authenticated", "service_role"] as const) {
      const error = await failureOf(() =>
        asActor(db, SCHEMA, { role, account: OUTSIDER, session: null }, () =>
          db.query("select operator_first_organization($1)", [NAME]),
        ),
      );
      assert.equal(error?.code, "42501", role);
    }
    for (const bad of [null, "", "   ", "x".repeat(201)]) {
      assert.equal((await ensure(bad)).state, "validation", String(bad));
    }
    assert.deepEqual(await names(), []);
  });

  it("out of reach and outdated screen: another name is refused and changes nothing", async () => {
    await ensure(NAME);
    const answer = await ensure("Another Invented School");
    assert.deepEqual(
      { state: answer.state, code: answer.code, reference: answer.reference },
      { state: "conflict", code: "organization_exists", reference: null },
    );
    assert.deepEqual(await names(), [NAME]);
  });

  it("repeated click: the same name, whatever its case, answers with the same organization", async () => {
    const first = await ensure(NAME);
    assert.equal((await ensure(NAME)).reference, first.reference);
    assert.equal((await ensure(NAME.toUpperCase())).reference, first.reference);
    assert.deepEqual(await names(), [NAME]);
  });

  it("two people at once: parallel calls create exactly one organization", async () => {
    const callers = await Promise.all(Array.from({ length: 5 }, () => openDatabase()));
    try {
      const answers = await Promise.all(
        callers.map(async (client) => {
          await useSchema(client, SCHEMA);
          return ensure(NAME, client);
        }),
      );
      assert.equal(new Set(answers.map((answer) => answer.reference)).size, 1);
      assert.ok(answers.every((answer) => answer.state === "success"));
      assert.deepEqual(await names(), [NAME]);
    } finally {
      await Promise.all(callers.map((client) => client.end()));
    }
  });
});
