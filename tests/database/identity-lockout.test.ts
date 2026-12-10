import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  asServiceRole,
  authenticated,
  callAs,
  count,
  emailHashFor,
  failureOf,
  IDENTITY_SCHEMAS,
  openIdentityDatabase,
  seedIdentityWorld,
  SUPER_ADMIN,
  asActor,
} from "./identity-support.ts";
import { openDatabase, bindSchema } from "./stack-support.ts";

/** The sign-in lockout with a controllable clock: attempt rows are moved back in time (BR2.3, NFR1.10). */
for (const schema of IDENTITY_SCHEMAS) {
  describe(`sign-in lockout in ${schema}`, () => {
    let db: pg.Client;
    const hash = emailHashFor("locked@example.test");

    before(async () => {
      db = await openIdentityDatabase(schema);
    });
    after(async () => {
      await db.end();
    });
    beforeEach(async () => {
      await seedIdentityWorld(db, schema);
    });

    const reserve = (value = hash) =>
      callAs(db, schema, asServiceRole, "sign_in_attempt_reserve($1)", [value]);
    const release = (attemptId: unknown, value = hash) =>
      callAs(db, schema, asServiceRole, "sign_in_attempt_release($1, $2)", [value, attemptId]);
    const clear = (value = hash) =>
      callAs(db, schema, asServiceRole, "sign_in_attempt_clear($1)", [value]);
    /** Moves every attempt of the hash back in time: the clock of the test. */
    const age = (minutes: number, value = hash) =>
      db.query(
        "update sign_in_attempts set attempted_at = attempted_at - make_interval(mins => $1) where email_hash = $2",
        [minutes, value],
      );
    /** The per-address lock key the three functions take (see 20261086_app_side_lockout.sql). */
    const lockKey = (value = hash) => `${schema}|sign_in|${value}`;

    it("reserves an attempt for an address with no attempts, and the same for any hash (no account is looked up)", async () => {
      const first = await reserve();
      assert.equal(first.code, "reserved");
      assert.match(String(first.attempt_id), /^[0-9a-f-]{36}$/);
      assert.equal((await reserve(emailHashFor("someone-else@example.test"))).code, "reserved");
    });

    it("locks after the fifth reserved attempt and not before", async () => {
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        assert.equal((await reserve()).code, "reserved", `attempt ${attempt}`);
      }
      assert.equal((await reserve()).code, "locked", "the sixth is refused");
    });

    it("does not store attempts made while locked, so the lock never extends itself", async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) await reserve();
      assert.equal(await count(db, "sign_in_attempts"), 5);
      for (let attempt = 0; attempt < 4; attempt += 1)
        assert.equal((await reserve()).code, "locked");
      assert.equal(await count(db, "sign_in_attempts"), 5);
      await age(14);
      assert.equal(
        (await reserve()).code,
        "locked",
        "still locked 14 minutes after the fifth attempt",
      );
      await age(2);
      assert.equal((await reserve()).code, "reserved", "open 16 minutes after the fifth attempt");
    });

    it("counts the 15 minutes from the latest attempt that completes the window, not from the first", async () => {
      await db.query(
        "insert into sign_in_attempts (email_hash, attempted_at) select $1, now() - make_interval(mins => m) from unnest(array[14, 13, 12, 11, 10]) as m",
        [hash],
      );
      assert.equal((await reserve()).code, "locked");
      await age(6);
      assert.equal(
        (await reserve()).code,
        "reserved",
        "16 minutes after the newest, 20 after the oldest",
      );
      await db.query("delete from sign_in_attempts");
      await db.query(
        "insert into sign_in_attempts (email_hash, attempted_at) select $1, now() - make_interval(mins => m) from unnest(array[14, 13, 12, 11, 10]) as m",
        [hash],
      );
      await age(4);
      assert.equal(
        (await reserve()).code,
        "locked",
        "the oldest is 18 minutes old but the newest only 14",
      );
    });

    it("does not lock for attempts spread over more than 15 minutes", async () => {
      await db.query(
        "insert into sign_in_attempts (email_hash, attempted_at) select $1, now() - make_interval(mins => m) from unnest(array[40, 30, 20, 10, 1]) as m",
        [hash],
      );
      assert.equal((await reserve()).code, "reserved");
    });

    it("clears the attempts after a successful sign-in, and clearing twice is harmless", async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) await reserve();
      assert.equal((await reserve()).code, "locked");
      assert.equal((await clear()).code, "cleared");
      assert.equal((await clear()).code, "cleared");
      assert.equal(await count(db, "sign_in_attempts"), 0);
      assert.equal((await reserve()).code, "reserved");
    });

    it("releases only the reservation that was named, and releasing twice is harmless", async () => {
      const first = await reserve();
      const second = await reserve();
      assert.equal((await release(first.attempt_id)).code, "released");
      assert.equal((await release(first.attempt_id)).code, "released");
      assert.equal(await count(db, "sign_in_attempts"), 1);
      assert.equal(
        await count(db, "sign_in_attempts", `id = '${String(second.attempt_id)}'`),
        1,
        "the other reservation stays",
      );
      const other = emailHashFor("other-release@example.test");
      assert.equal((await release(second.attempt_id, other)).code, "released");
      assert.equal(
        await count(db, "sign_in_attempts"),
        1,
        "another address's hash removes nothing",
      );
    });

    it("keeps a reservation that is never released counted as a failure (a crash between reserve and answer)", async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) await reserve();
      assert.equal((await reserve()).code, "locked");
    });

    it("keeps the hashes apart: locking one address leaves another open", async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) await reserve();
      assert.equal((await reserve(emailHashFor("other@example.test"))).code, "reserved");
    });

    it("keeps at most 20 attempts per hash", async () => {
      await db.query(
        "insert into sign_in_attempts (email_hash, attempted_at) select $1, now() - make_interval(mins => 300 - m) from generate_series(1, 30) as m",
        [hash],
      );
      assert.equal((await reserve()).code, "reserved");
      assert.equal(await count(db, "sign_in_attempts", `email_hash = '${hash}'`), 20);
    });

    it("never holds more than 20 rows after 25 reserve-and-fail cycles (NFR4.6)", async () => {
      const other = emailHashFor("cycles@example.test");
      for (let cycle = 0; cycle < 25; cycle += 1) {
        const answer = await reserve(other);
        // After the fifth the address is locked and stores nothing; age the rows so cycles keep reserving.
        if (answer.code === "locked") await age(20, other);
        assert.ok((await count(db, "sign_in_attempts", `email_hash = '${other}'`)) <= 20);
      }
    });

    it("stamps a reservation when it is written, not when the request started waiting for the lock (R-04)", async () => {
      const holder = await openDatabase();
      try {
        await bindSchema(holder, schema);
        await holder.query("begin");
        await holder.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey()]);
        const started = Date.now();
        const waiting = reserve();
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await holder.query("rollback");
        assert.equal((await waiting).code, "reserved");
        const stamped = (
          await db.query(
            "select extract(epoch from attempted_at) * 1000 as ms from sign_in_attempts where email_hash = $1",
            [hash],
          )
        ).rows[0].ms as number;
        assert.ok(
          stamped - started >= 1000,
          `stamped ${stamped - started} ms after the request began`,
        );
      } finally {
        await holder.end();
      }
    });

    it("the sign-in service's database role no longer has its own grant on the schema (R-01)", async () => {
      // Checks the role's own grant, not effective access: the public schema also gives usage to everyone.
      const row = await db.query(
        `select count(*)::int as grants
           from pg_namespace n, aclexplode(coalesce(n.nspacl, '{}')) a
          where n.nspname = $1 and a.grantee = 'supabase_auth_admin'::regrole`,
        [schema],
      );
      assert.equal(row.rows[0].grants, 0);
    });

    it("refuses a malformed hash without storing anything", async () => {
      for (const bad of ["", "abc", "Z".repeat(64), "A".repeat(64)]) {
        assert.equal((await reserve(bad)).state, "validation");
        assert.equal((await clear(bad)).state, "validation");
        assert.equal((await release(randomUUID(), bad)).state, "validation");
      }
      assert.equal((await release(null)).state, "validation");
      assert.equal(await count(db, "sign_in_attempts"), 0);
    });

    it("is executable only by the service role: signed-in accounts, anon and the table are out of reach", async () => {
      for (const sql of [
        "sign_in_attempt_reserve($1)",
        "sign_in_attempt_clear($1)",
        "sign_in_attempt_release($1, gen_random_uuid())",
      ]) {
        for (const actor of [authenticated(SUPER_ADMIN), { role: "anon" as const }]) {
          const error = await failureOf(() => callAs(db, schema, actor, sql, [hash]));
          assert.equal(error?.code, "42501", `${sql} as ${actor.role}`);
        }
      }
      const table = await failureOf(() =>
        asActor(db, schema, asServiceRole, () => db.query("select * from sign_in_attempts")),
      );
      assert.equal(table?.code, "42501");
    });

    it("no longer has the replaced steps or the password hook", async () => {
      const left = await db.query(
        `select count(*)::int as n from pg_proc p
          where p.pronamespace = $1::regnamespace
            and p.proname in ('sign_in_lockout_check', 'sign_in_attempt_record', 'password_verification_hook')`,
        [schema],
      );
      assert.equal(left.rows[0].n, 0);
      const clearArguments = await db.query(
        `select pg_get_function_identity_arguments(p.oid) as arguments from pg_proc p
          where p.pronamespace = $1::regnamespace and p.proname = 'sign_in_attempt_clear'`,
        [schema],
      );
      assert.deepEqual(
        clearArguments.rows.map((row) => row.arguments),
        ["p_email_hash text"],
      );
    });

    it("tells the server whether a reset may be sent: active, deactivated or unknown, ignoring case and spaces", async () => {
      const recovery = (address: string) =>
        callAs(db, schema, asServiceRole, "account_recovery_check($1)", [address]);
      const address = (await db.query("select email from accounts where id = $1", [SUPER_ADMIN]))
        .rows[0].email as string;
      assert.equal((await recovery(`  ${address.toUpperCase()}  `)).code, "active");
      await db.query("update accounts set status = 'deactivated' where id = $1", [SUPER_ADMIN]);
      assert.equal((await recovery(address)).code, "deactivated");
      assert.equal((await recovery("nobody@example.test")).code, "unknown");
      assert.equal((await recovery("")).code, "unknown");
      for (const actor of [authenticated(SUPER_ADMIN), { role: "anon" as const }]) {
        const error = await failureOf(() =>
          callAs(db, schema, actor, "account_recovery_check($1)", [address]),
        );
        assert.equal(error?.code, "42501", actor.role);
      }
    });

    it("lets exactly one of ten simultaneous attempts through when four are already counted", async () => {
      await db.query(
        "insert into sign_in_attempts (email_hash, attempted_at) select $1, now() - make_interval(mins => m) from unnest(array[4, 3, 2, 1]) as m",
        [hash],
      );
      const clients: pg.Client[] = [];
      try {
        for (let index = 0; index < 10; index += 1) {
          const client = await openDatabase();
          await bindSchema(client, schema);
          clients.push(client);
        }
        const answers = await Promise.all(
          clients.map((client) =>
            callAs(client, schema, asServiceRole, "sign_in_attempt_reserve($1)", [hash]),
          ),
        );
        assert.equal(answers.filter((answer) => answer.code === "reserved").length, 1);
        assert.equal(answers.filter((answer) => answer.code === "locked").length, 9);
        assert.equal(await count(db, "sign_in_attempts"), 5);
      } finally {
        await Promise.all(clients.map((client) => client.end()));
      }
    });

    it("gives up with an error when another request holds the address's lock for longer than the lock timeout", async () => {
      const holder = await openDatabase();
      try {
        await bindSchema(holder, schema);
        await holder.query("begin");
        await holder.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey()]);
        const started = Date.now();
        const error = await failureOf(() => reserve());
        assert.equal(error?.code, "55P03", "lock_not_available");
        assert.ok(Date.now() - started < 8000, "ends before the app's 8-second limit");
        assert.equal(await count(db, "sign_in_attempts"), 0, "nothing was stored");
        await holder.query("rollback");
        assert.equal((await reserve()).code, "reserved", "works again once the lock is free");
      } finally {
        await holder.end();
      }
    });

    it("makes release and clear give up with an error, storing and removing nothing, while another request holds the address's lock (NFR1.5)", async () => {
      const kept = await reserve();
      const holder = await openDatabase();
      try {
        await bindSchema(holder, schema);
        await holder.query("begin");
        await holder.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey()]);
        const releaseError = await failureOf(() => release(kept.attempt_id));
        assert.equal(releaseError?.code, "55P03");
        const clearError = await failureOf(() => clear());
        assert.equal(clearError?.code, "55P03");
        await holder.query("rollback");
        assert.equal(await count(db, "sign_in_attempts"), 1, "the reservation is still there");
        assert.equal((await release(kept.attempt_id)).code, "released");
        assert.equal(await count(db, "sign_in_attempts"), 0);
      } finally {
        await holder.end();
      }
    });

    it("does not make a different address wait for a held lock", async () => {
      const holder = await openDatabase();
      try {
        await bindSchema(holder, schema);
        await holder.query("begin");
        await holder.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey()]);
        const started = Date.now();
        const other = await reserve(emailHashFor("free-address@example.test"));
        assert.equal(other.code, "reserved");
        assert.ok(Date.now() - started < 3000, "no waiting for the other address's lock");
        await holder.query("rollback");
      } finally {
        await holder.end();
      }
    });
  });
}
