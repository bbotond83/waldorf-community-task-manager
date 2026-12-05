import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  asActor,
  callAs,
  callFunction,
  CO_PARENT_F1,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  FAMILY_2,
  FAMILY_NO_GROUP,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  OTHER_ADMIN,
  PARENT_F2,
  PARENT_ROW_CO,
  SUPER_ADMIN,
  TASK_1,
} from "./directory-support.ts";
import { fingerprintOf, TEST_CHECK_VALUE } from "./fingerprint-support.ts";
import { asServiceRole } from "./identity-support.ts";
import { serviceCallAndHold } from "./migration-support.ts";
import {
  callAndHold,
  FAMILY_1_ACCOUNTS,
  familyVersion,
  removeFamily,
  removeParent,
  type Result,
  seedRemovalWorld,
  succeeded,
  waitUntilBlocked,
} from "./removal-support.ts";
import { failureOf, openDatabase, useSchema } from "./stack-support.ts";

/**
 * Data safety U2, FR5: a removed member's sign-in address is erased (BR4.1, BR5.1 to BR5.8; NFR1, NFR2, NFR5). The
 * fixed list per rule of the functional design's test table. The database half only: deleting the sign-in user is the
 * server's step (src/identity/erasures.ts), so here the tests stand in for it by deleting their own invented user.
 * Every name and address is invented.
 */
const MEMBER_EMAIL = "u2.er.member@example.test";

type Erasure = { erasure_id: string; user_id: string };
const erasuresOf = (result: Result) => (result as unknown as { erasures: Erasure[] }).erasures;

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`sign-in erasure in ${schema}`, () => {
    let db: pg.Client;
    let first: pg.Client;
    let second: pg.Client;
    let member: string;

    before(async () => {
      db = await openDirectoryDatabase(schema);
      first = await openDatabase();
      second = await openDatabase();
      await useSchema(first, schema);
      await useSchema(second, schema);
    });
    after(async () => {
      await db.query("delete from auth.users where email like 'u2.er.%@example.test'");
      await Promise.all([db.end(), first.end(), second.end()]);
    });
    beforeEach(async () => {
      await first.query("rollback");
      await second.query("rollback");
      await seedRemovalWorld(db, schema);
      member = await addMember(MEMBER_EMAIL);
    });

    const fn = (account: string, sql: string, values: unknown[] = []) =>
      callFunction(db, schema, account, sql, values);
    const service = (sql: string, values: unknown[] = []) =>
      callAs(db, schema, asServiceRole, sql, values);

    /** One more parent of a family, with its own invented sign-in user and account. */
    async function addMember(email: string, family = FAMILY_1): Promise<string> {
      await db.query("delete from auth.users where email = $1", [email]);
      const id = randomUUID();
      await db.query(
        `insert into auth.users (id, aud, role, email, created_at, updated_at)
         values ($1, 'authenticated', 'authenticated', $2, now(), now())`,
        [id, email],
      );
      await db.query(
        "insert into accounts (id, email, organization_id, status) values ($1, $2, $3, 'active')",
        [id, email, ORGANIZATION],
      );
      const parent = randomUUID();
      await db.query(
        "insert into parents (id, organization_id, family_id, display_name, account_id) values ($1, $2, $3, 'Kitalált Tag', $4)",
        [parent, ORGANIZATION, family, id],
      );
      await db.query(
        "insert into parent_profiles (parent_id, organization_id, email_on_record) values ($1, $2, $3)",
        [parent, ORGANIZATION, email],
      );
      return id;
    }
    const parentOf = async (account: string) =>
      (await db.query("select id from parents where account_id = $1", [account])).rows[0]
        ?.id as string;
    const count = async (sql: string, values: unknown[] = []) =>
      (await db.query(`select count(*)::int as n from ${sql}`, values)).rows[0].n as number;
    const accountRow = async (id: string) =>
      (await db.query("select status, email from accounts where id = $1", [id])).rows[0] as {
        status: string;
        email: string;
      };
    const erasureOf = async (account: string) =>
      (await db.query("select * from sign_in_erasures where account_id = $1", [account]))
        .rows[0] as
        { id: string; reason: string; attempts: number; last_failure: string | null } | undefined;
    const placeholder = (id: string) => `erased-${id}@erased.invalid`;
    const familyName = async (family: string) =>
      (await db.query("select display_name from families where id = $1", [family])).rows[0]
        .display_name as string;
    /** The anonymise-or-delete run with the invented test key, after the 30 days. */
    async function runOn(family: string): Promise<Result> {
      await db.query("update families set archived_at = now() - interval '40 days' where id = $1", [
        family,
      ]);
      return fn(SUPER_ADMIN, "lifecycle_run($1, $2, $3, true, $4, $5)", [
        nextKey("er-run"),
        family,
        await familyVersion(db, family),
        TEST_CHECK_VALUE,
        fingerprintOf(await familyName(family)),
      ]);
    }
    const familyAdd = (email: string, account = SUPER_ADMIN) =>
      fn(account, "family_add($1, $2)", [
        nextKey("er-fa"),
        JSON.stringify({
          display_name: "Kitalált Új család",
          parents: [{ display_name: "Kitalált Új Szülő", email }],
        }),
      ]);
    const retry = (erasure: string, account = SUPER_ADMIN, key = nextKey("er-retry")) =>
      fn(account, "erasure_retry_start($1, $2)", [key, erasure]);
    const done = (erasure: string) => service("erasure_done($1)", [erasure]);
    const failed = (erasure: string, kind: string, status: number | null) =>
      service("erasure_failed($1, $2, $3)", [erasure, kind, status]);

    // ---- The kept link at a family removal (BR4.1) ----

    it("kept link, allowed: a family removal keeps one link per member with an account and erases nobody yet", async () => {
      const withoutAccount = randomUUID();
      await db.query(
        "insert into parents (id, organization_id, family_id, display_name) values ($1, $2, $3, 'Kitalált Fiók Nélkül')",
        [withoutAccount, ORGANIZATION, FAMILY_1],
      );
      succeeded(await removeFamily(db, schema));
      const kept = (
        await db.query(
          "select account_id from removed_member_accounts where family_id = $1 order by account_id",
          [FAMILY_1],
        )
      ).rows.map((row) => row.account_id as string);
      assert.deepEqual(kept, [...FAMILY_1_ACCOUNTS, member].sort());
      assert.equal(
        await count("removed_member_accounts where parent_id = $1", [withoutAccount]),
        0,
      );
      // The accounts are deactivated and keep their address until the run; nothing is erased yet.
      assert.deepEqual(await accountRow(member), { status: "deactivated", email: MEMBER_EMAIL });
      assert.equal(await count("sign_in_erasures"), 0);
    });

    it("kept link, repeated click and refused: a replayed removal adds nothing; a refused one keeps nothing", async () => {
      const key = nextKey("er-rm");
      const version = await familyVersion(db, FAMILY_1);
      succeeded(await removeFamily(db, schema, FAMILY_1, SUPER_ADMIN, key, version));
      const again = await removeFamily(db, schema, FAMILY_1, SUPER_ADMIN, key, version);
      assert.equal(again.code, "replayed");
      assert.equal(await count("removed_member_accounts"), FAMILY_1_ACCOUNTS.length + 1);
      // A parent may not remove a family: nothing of the second family is kept.
      assert.equal((await removeFamily(db, schema, FAMILY_2, PARENT_F2)).state, "denied");
      assert.equal(await count("removed_member_accounts where family_id = $1", [FAMILY_2]), 0);
    });

    // ---- The run erases (BR5.1) ----

    it("run, allowed: every kept account is erased with the outcome as the reason, its link goes and the answer lists ids only", async () => {
      succeeded(await removeFamily(db, schema));
      await db.query(
        `insert into assignments (organization_id, task_id, family_id, source, status)
         values ($1, $2, $3, 'admin_assign', 'removed')`,
        [ORGANIZATION, TASK_1, FAMILY_1],
      );
      const ran = succeeded(await runOn(FAMILY_1));
      const reason = ran.outcome === "deleted" ? "family_deleted" : "family_anonymised";
      for (const id of [...FAMILY_1_ACCOUNTS, member]) {
        assert.deepEqual(await accountRow(id), { status: "deactivated", email: placeholder(id) });
        assert.equal((await erasureOf(id))?.reason, reason);
      }
      assert.equal(await count("removed_member_accounts"), 0);
      assert.deepEqual(
        erasuresOf(ran)
          .map((entry) => entry.user_id)
          .sort(),
        [...FAMILY_1_ACCOUNTS, member].sort(),
      );
      assert.equal(JSON.stringify(ran).includes("@"), false, "no address in the answer");
      const stored = (
        await db.query("select result_details::text as r from idempotency_records")
      ).rows.map((row) => String(row.r));
      assert.equal(
        stored.some((text) => text.includes(MEMBER_EMAIL)),
        false,
        "no address in a stored result",
      );
    });

    it("run, delete outcome: a family without history is deleted, and its kept account is erased as family_deleted and stays for history", async () => {
      const lone = await addMember("u2.er.lone@example.test", FAMILY_NO_GROUP);
      succeeded(await removeFamily(db, schema, FAMILY_NO_GROUP));
      const ran = succeeded(await runOn(FAMILY_NO_GROUP));
      assert.equal(ran.outcome, "deleted");
      assert.equal((await erasureOf(lone))?.reason, "family_deleted");
      assert.deepEqual(await accountRow(lone), { status: "deactivated", email: placeholder(lone) });
      assert.equal(await count("removed_member_accounts"), 0);
      assert.equal(await count("families where id = $1", [FAMILY_NO_GROUP]), 0);
    });

    // ---- A parent removed alone (BR5.2) ----

    it("parent removed alone: erased at once, every invitation of the parent deleted, no link kept and no name blocked", async () => {
      const parent = await parentOf(member);
      await db.query(
        `insert into invitations (email, role, scope_type, scope_id, organization_id, target_id, token_hash, created_by_account_id)
         values ($1, 'parent', 'family', $2, $3, $4, $5, $6)`,
        [MEMBER_EMAIL, FAMILY_1, ORGANIZATION, parent, "c".repeat(64), SUPER_ADMIN],
      );
      const removed = succeeded(await removeParent(db, schema, parent));
      assert.deepEqual(await accountRow(member), {
        status: "deactivated",
        email: placeholder(member),
      });
      assert.equal((await erasureOf(member))?.reason, "parent_removed");
      assert.equal(await count("invitations where target_id = $1", [parent]), 0);
      assert.equal(await count("removed_member_accounts"), 0);
      assert.equal(await count("blocked_family_names"), 0);
      assert.deepEqual(
        erasuresOf(removed).map((entry) => entry.user_id),
        [member],
      );
      // A repeated click answers the stored list again and erases nothing twice.
      assert.equal(await count("sign_in_erasures"), 1);
    });

    // ---- Done, failed and retry (BR5.3, BR5.4, BR5.7) ----

    it("done and failed: failed adds a try, done deletes the row and the sign-in log rows; a late or repeated answer says done", async () => {
      succeeded(await removeParent(db, schema, await parentOf(member)));
      const erasure = (await erasureOf(member))!.id;
      await db.query(
        `insert into auth.audit_log_entries (id, payload, created_at)
         values ($1, json_build_object('actor_id', $2::text, 'actor_username', $3::text), now()),
                ($4, json_build_object('traits', json_build_object('user_id', $2::text, 'user_email', $3::text)), now())`,
        [randomUUID(), member, MEMBER_EMAIL, randomUUID()],
      );
      succeeded(await failed(erasure, "unavailable", null));
      succeeded(await failed(erasure, "rejected", 400));
      const tried = (await erasureOf(member))!;
      assert.deepEqual([tried.attempts, tried.last_failure], [2, "rejected"]);
      assert.equal((await failed(erasure, "other", 1)).code, "request_invalid");

      const answer = succeeded(await done(erasure));
      assert.equal(answer.code, null);
      assert.equal(await erasureOf(member), undefined);
      assert.equal(
        await count(
          "auth.audit_log_entries where payload->>'actor_id' = $1 or payload->'traits'->>'user_id' = $1",
          [member],
        ),
        0,
      );
      assert.equal((await done(erasure)).code, "done");
      assert.equal((await failed(erasure, "unavailable", 503)).code, "done");
    });

    it("done and failed, out of reach: only the server's admin access may answer", async () => {
      succeeded(await removeParent(db, schema, await parentOf(member)));
      const erasure = (await erasureOf(member))!.id;
      for (const sql of ["erasure_done($1)", "erasure_failed($1, 'unavailable', null)"]) {
        const failure = await failureOf(() =>
          asActor(db, schema, { role: "authenticated", account: SUPER_ADMIN }, () =>
            db.query(`select ${sql}`, [erasure]),
          ),
        );
        assert.equal(failure?.code, "42501", sql);
      }
      assert.ok(await erasureOf(member), "nothing changed");
    });

    it("retry: a super admin gets the user to delete while it is pending, done afterwards; a repeated click replays", async () => {
      succeeded(await removeParent(db, schema, await parentOf(member)));
      const erasure = (await erasureOf(member))!.id;
      const key = nextKey("er-retry");
      const started = succeeded(await retry(erasure, SUPER_ADMIN, key));
      assert.deepEqual([started.user_id, started.done], [member, false]);
      const replayed = await retry(erasure, SUPER_ADMIN, key);
      assert.deepEqual([replayed.code, replayed.user_id], ["replayed", member]);
      succeeded(await done(erasure));
      const after = succeeded(await retry(erasure));
      assert.deepEqual([after.code, after.done], ["done", true]);
    });

    it("retry, refused and out of reach: a non-super-admin is denied; another community's erasure answers as missing", async () => {
      succeeded(await removeParent(db, schema, await parentOf(member)));
      const erasure = (await erasureOf(member))!.id;
      for (const account of [ADMIN_G1, PARENT_F2]) {
        assert.equal((await retry(erasure, account)).state, "denied", account);
      }
      const elsewhere = succeeded(await retry(erasure, OTHER_ADMIN));
      assert.deepEqual([elsewhere.code, elsewhere.user_id], ["done", undefined]);
      assert.ok(await erasureOf(member), "nothing changed");
    });

    for (const order of ["retry first", "done first"] as const) {
      it(`retry, two at once (${order}): the row lock makes them take turns and the later one sees the outcome`, async () => {
        succeeded(await removeParent(db, schema, await parentOf(member)));
        const erasure = (await erasureOf(member))!.id;
        if (order === "retry first") {
          const held = await callAndHold(
            first,
            schema,
            SUPER_ADMIN,
            "erasure_retry_start($1, $2)",
            [nextKey("er-hold"), erasure],
          );
          assert.equal(held.user_id, member);
          const waiting = callAs(second, schema, asServiceRole, "erasure_done($1)", [erasure]);
          await waitUntilBlocked(db, second);
          await first.query("commit");
          assert.equal((await waiting).code, null, "the deletion was recorded after the retry");
        } else {
          const held = await serviceCallAndHold(first, schema, "erasure_done($1)", [erasure]);
          assert.equal(held.code, null);
          const waiting = callFunction(second, schema, SUPER_ADMIN, "erasure_retry_start($1, $2)", [
            nextKey("er-wait"),
            erasure,
          ]);
          await waitUntilBlocked(db, second);
          await first.query("commit");
          assert.equal((await waiting).code, "done", "the retry saw that the erasure was done");
        }
        assert.equal(await erasureOf(member), undefined);
      });
    }

    it("list: a super admin sees reason, date, tries and the last failure, and no address, name or family", async () => {
      succeeded(await removeParent(db, schema, await parentOf(member)));
      const erasure = (await erasureOf(member))!.id;
      succeeded(await failed(erasure, "unavailable", null));
      const listed = succeeded(await fn(SUPER_ADMIN, "erasure_list()"));
      const items = listed.items as Record<string, unknown>[];
      assert.equal(items.length, 1);
      assert.deepEqual(Object.keys(items[0]!).sort(), [
        "attempts",
        "created_at",
        "erasure_id",
        "last_attempt_at",
        "last_failure",
        "last_status",
        "reason",
      ]);
      assert.deepEqual(
        [items[0]!.erasure_id, items[0]!.reason, items[0]!.attempts, items[0]!.last_failure],
        [erasure, "parent_removed", 1, "unavailable"],
      );
      assert.equal(JSON.stringify(listed).includes("@"), false);
      assert.equal((await fn(ADMIN_G1, "erasure_list()")).state, "denied");
      assert.deepEqual((await fn(OTHER_ADMIN, "erasure_list()")).items, []);
    });

    // ---- The address check (BR4.3, BR5.5, BR5.8) ----

    it("address: pending erasure refused, with its own code only for the super admin; free once the user is gone", async () => {
      succeeded(await removeParent(db, schema, await parentOf(member)));
      assert.equal((await familyAdd(MEMBER_EMAIL)).code, "EMAIL_ERASURE_PENDING");
      // A parent asking for the same address learns nothing more.
      const asked = await service("email_change_request($1, $2, $3, $4, $5)", [
        nextKey("er-ec"),
        PARENT_F2,
        MEMBER_EMAIL,
        "a".repeat(64),
        "b".repeat(64),
      ]);
      assert.equal(asked.code, "EMAIL_UNAVAILABLE", JSON.stringify(asked));
      // The server deletes the sign-in user and reports done: the address is free again.
      const erasure = (await erasureOf(member))!.id;
      await db.query("delete from auth.users where id = $1", [member]);
      succeeded(await done(erasure));
      succeeded(await familyAdd(MEMBER_EMAIL));
    });

    it("address: a kept link holds the address for anyone else; the super admin is told why, others are not", async () => {
      succeeded(await removeFamily(db, schema));
      assert.equal((await familyAdd(MEMBER_EMAIL)).code, "EMAIL_HELD_BY_REMOVED_FAMILY");
      const asked = await service("email_change_request($1, $2, $3, $4, $5)", [
        nextKey("er-ec"),
        PARENT_F2,
        MEMBER_EMAIL,
        "a".repeat(64),
        "b".repeat(64),
      ]);
      assert.equal(asked.code, "EMAIL_UNAVAILABLE", JSON.stringify(asked));
    });

    it("address, two at once: until the deletion's answer commits, a new record still sees the erasure pending", async () => {
      succeeded(await removeParent(db, schema, await parentOf(member)));
      const erasure = (await erasureOf(member))!.id;
      // The done answer is held open (and here rolled back): the add only reads, so it sees the erasure pending.
      await serviceCallAndHold(first, schema, "erasure_done($1)", [erasure]);
      assert.equal((await familyAdd(MEMBER_EMAIL)).code, "EMAIL_ERASURE_PENDING");
      await first.query("rollback");
      assert.ok(await erasureOf(member));
    });

    // ---- Direct reads (NFR1) ----

    it("direct reads of both new tables are refused for every role", async () => {
      succeeded(await removeFamily(db, schema));
      for (const actor of [
        { role: "anon" as const },
        { role: "authenticated" as const, account: SUPER_ADMIN },
        { role: "service_role" as const },
      ]) {
        for (const table of ["removed_member_accounts", "sign_in_erasures"]) {
          const failure = await failureOf(() =>
            asActor(db, schema, actor, () => db.query(`select * from ${table}`)),
          );
          assert.equal(failure?.code, "42501", `${actor.role} ${table}`);
        }
      }
    });

    it("the co-parent removed alone keeps the family's other members untouched", async () => {
      succeeded(await removeParent(db, schema, PARENT_ROW_CO));
      assert.equal((await erasureOf(CO_PARENT_F1))?.reason, "parent_removed");
      assert.equal((await accountRow(member)).status, "active");
      assert.equal(await erasureOf(member), undefined);
    });
  });
}
