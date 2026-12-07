import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  callFunction,
  GROUP_1,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  PARENT_ROW_F1,
  PARENT_ROW_F2,
  seedCoordinationWorld,
  SUPER_ADMIN,
  uuid,
} from "./directory-support.ts";
import { NOTIFICATION_SCHEMAS } from "./notifications-support.ts";
import { callAndHold, waitUntilBlocked } from "./removal-support.ts";
import { ensureAccount, openDatabase, useSchema } from "./stack-support.ts";

/** Invented accounts: two active parents of family A, one parent of A whose account is closed, one parent of B. */
const ACCOUNT_A = "bbbbbbbb-0000-4000-8000-000000000361";
const ACCOUNT_A2 = "bbbbbbbb-0000-4000-8000-000000000362";
const ACCOUNT_A_CLOSED = "bbbbbbbb-0000-4000-8000-000000000363";
const ACCOUNT_B = "bbbbbbbb-0000-4000-8000-000000000364";
const FAMILY_A = uuid(98601);
const FAMILY_B = uuid(98602);
const PARENT_A = uuid(98611);
const PARENT_A2 = uuid(98612);
const PARENT_A_CLOSED = uuid(98613);
const PARENT_A_ARCHIVED = uuid(98614);
const PARENT_B = uuid(98615);
const TASK_P = uuid(98621);
const TASK_Q = uuid(98622);

/**
 * QA-36-05 (FR5.1 to FR5.5): a sign-up, an administrator's assignment and an administrator's removal of a place each
 * give every active parent of the family one in-app notice and one queued e-mail, through notice_send. A parent who is
 * not active, or whose account is closed, gets neither. A repeated command adds nothing; a new place on the same duty
 * is a new event. The reminder planning of the old hooks stays. The fixed list of must-have tests, by test name prefix:
 * allowed, refused, out of reach, outdated screen, repeated click, two at once. Every name is invented.
 */
for (const schema of NOTIFICATION_SCHEMAS) {
  describe(`QA-36-05 duty notices with e-mail in ${schema}`, () => {
    let db: pg.Client;

    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
      await db.end();
    });
    beforeEach(async () => {
      await seedCoordinationWorld(db, schema);
      for (const id of [ACCOUNT_A, ACCOUNT_A2, ACCOUNT_B]) {
        await ensureAccount(db, { id, organization: ORGANIZATION });
      }
      await ensureAccount(db, {
        id: ACCOUNT_A_CLOSED,
        organization: ORGANIZATION,
        status: "deactivated",
      });
      await db.query(
        "insert into families (id, organization_id, display_name) values ($1, $3, 'Kitalált Alfa család'), ($2, $3, 'Kitalált Béta család')",
        [FAMILY_A, FAMILY_B, ORGANIZATION],
      );
      await db.query(
        `insert into app_role_grants (subject_id, role, scope_type, scope_id, organization_id)
         values ($1, 'parent', 'family', $4, $6), ($2, 'parent', 'family', $4, $6), ($3, 'parent', 'family', $5, $6)`,
        [ACCOUNT_A, ACCOUNT_A2, ACCOUNT_B, FAMILY_A, FAMILY_B, ORGANIZATION],
      );
      await db.query(
        `insert into parents (id, organization_id, family_id, display_name, account_id, status)
         values ($1, $6, $7, 'Kitalált Aladár', $9, 'active'),
                ($2, $6, $7, 'Kitalált Aliz', $10, 'active'),
                ($3, $6, $7, 'Kitalált Ármin', $11, 'active'),
                ($4, $6, $7, 'Kitalált Ágota', null, 'archived'),
                ($5, $6, $8, 'Kitalált Bence', $12, 'active')`,
        [
          PARENT_A,
          PARENT_A2,
          PARENT_A_CLOSED,
          PARENT_A_ARCHIVED,
          PARENT_B,
          ORGANIZATION,
          FAMILY_A,
          FAMILY_B,
          ACCOUNT_A,
          ACCOUNT_A2,
          ACCOUNT_A_CLOSED,
          ACCOUNT_B,
        ],
      );
      await db.query(
        `insert into tasks (id, organization_id, group_id, title, capacity, starts_at, ends_at, location)
         values ($1, $3, $4, 'Kitalált Pakolás', 2, now() + interval '8 days', now() + interval '8 days 2 hours', 'Terem'),
                ($2, $3, $4, 'Kitalált Gereblyézés', 2, now() + interval '9 days', now() + interval '9 days 2 hours', 'Kert')`,
        [TASK_P, TASK_Q, ORGANIZATION, GROUP_1],
      );
    });

    const as = (account: string, sql: string, values: unknown[] = [], client = db) =>
      callFunction(client, schema, account, sql, values);
    const taskVersion = async (id: string) =>
      (await db.query("select version from tasks where id = $1", [id])).rows[0].version as number;
    const signUp = async (
      account: string,
      task: string,
      options: { key?: string; version?: number; client?: pg.Client } = {},
    ) =>
      as(
        account,
        "duty_sign_up($1, $2, $3)",
        [options.key ?? nextKey("qa36-su"), task, options.version ?? (await taskVersion(task))],
        options.client ?? db,
      );
    const placeOf = async (family: string, task: string) =>
      (
        await db.query(
          "select id, version from assignments where family_id = $1 and task_id = $2 and status <> 'removed'",
          [family, task],
        )
      ).rows[0] as { id: string; version: number } | undefined;
    const assign = async (
      account: string,
      family: string,
      task: string,
      key = nextKey("qa36-as"),
    ) =>
      as(account, "assignment_assign($1, $2, $3, $4)", [
        key,
        task,
        family,
        await taskVersion(task),
      ]);
    const removePlace = async (account: string, family: string, task: string) => {
      const place = (await placeOf(family, task))!;
      return as(account, "assignment_remove($1, $2, $3)", [
        nextKey("qa36-rm"),
        place.id,
        place.version,
      ]);
    };
    /** [notices, queued e-mails] of one parent and kind. */
    const sent = async (parent: string, kind: string) => {
      const row = (
        await db.query(
          `select (select count(*)::int from notifications where parent_id = $1 and kind = $2) as notices,
                  (select count(*)::int from email_deliveries where parent_id = $1 and kind = $2 and status = 'queued') as emails`,
          [parent, kind],
        )
      ).rows[0] as { notices: number; emails: number };
      return [row.notices, row.emails];
    };
    const totals = async () =>
      (
        await db.query(
          "select (select count(*)::int from notifications) as notices, (select count(*)::int from email_deliveries) as emails",
        )
      ).rows[0] as { notices: number; emails: number };
    const recipients = async (task: string) =>
      (
        await db.query(
          `select distinct r.family_id from reminder_recipients r join reminder_jobs j on j.id = r.reminder_job_id
            where j.task_id = $1 and r.status = 'active' and j.status not in ('stale', 'cancelled') order by 1`,
          [task],
        )
      ).rows.map((row) => row.family_id as string);
    const nobodyElse = async (expected: { notices: number; emails: number }) =>
      assert.deepEqual(await totals(), expected, "no other parent got a notice or an e-mail");

    it("allowed: a sign-up gives each active parent of the family one notice and one queued e-mail, and plans the reminders (FR5.1, FR5.4)", async () => {
      const result = await signUp(ACCOUNT_A, TASK_P);
      assert.equal(result.state, "success", JSON.stringify(result));
      for (const parent of [PARENT_A, PARENT_A2]) {
        assert.deepEqual(await sent(parent, "sign_up_confirmed"), [1, 1], parent);
      }
      await nobodyElse({ notices: 2, emails: 2 });
      assert.deepEqual(
        await recipients(TASK_P),
        [FAMILY_A],
        "the family is on the task's reminders",
      );
    });

    it("allowed: an administrator's assignment gives each active parent a notice and an e-mail that say an administrator assigned the duty (FR5.2, FR5.4)", async () => {
      for (const [admin, task] of [
        [SUPER_ADMIN, TASK_P],
        [ADMIN_G1, TASK_Q],
      ] as const) {
        const result = await assign(admin, FAMILY_A, task);
        assert.equal(result.state, "success", JSON.stringify(result));
      }
      for (const parent of [PARENT_A, PARENT_A2]) {
        assert.deepEqual(await sent(parent, "assigned_by_admin"), [2, 2], parent);
        assert.deepEqual(await sent(parent, "sign_up_confirmed"), [0, 0], parent);
      }
      const words = (
        await db.query("select detail from notice_facts_task($1, $2, 'assigned_by_admin')", [
          TASK_P,
          PARENT_A,
        ])
      ).rows[0].detail as string;
      assert.match(
        words,
        /^Az adminisztrátor beosztotta a családotokat erre a feladatra: Kitalált Pakolás, /,
      );
      const title = (
        await db.query("select title_prefix from notice_kinds where kind = 'assigned_by_admin'")
      ).rows[0].title_prefix as string;
      assert.match(title, /adminisztrátor/);
      assert.deepEqual(await recipients(TASK_P), [FAMILY_A]);
    });

    it("allowed: an administrator's removal of a place gives each active parent a notice and an e-mail, and clears the family's reminders for that duty (FR5.3, FR5.4)", async () => {
      assert.equal((await signUp(ACCOUNT_A, TASK_P)).state, "success");
      assert.equal((await signUp(ACCOUNT_B, TASK_P)).state, "success");
      const result = await removePlace(ADMIN_G1, FAMILY_A, TASK_P);
      assert.equal(result.state, "success", JSON.stringify(result));
      for (const parent of [PARENT_A, PARENT_A2]) {
        assert.deepEqual(await sent(parent, "place_removed"), [1, 1], parent);
      }
      assert.deepEqual(await sent(PARENT_B, "place_removed"), [0, 0]);
      assert.deepEqual(
        await recipients(TASK_P),
        [FAMILY_B],
        "family A has no reminder left for the duty",
      );
    });

    it("refused: a parent who is not active, or whose account is closed, gets neither the notice nor the e-mail (FR5.1)", async () => {
      assert.equal((await signUp(ACCOUNT_A, TASK_P)).state, "success");
      assert.equal((await assign(SUPER_ADMIN, FAMILY_A, TASK_Q)).state, "success");
      assert.equal((await removePlace(SUPER_ADMIN, FAMILY_A, TASK_Q)).state, "success");
      for (const parent of [PARENT_A_CLOSED, PARENT_A_ARCHIVED]) {
        for (const kind of ["sign_up_confirmed", "assigned_by_admin", "place_removed"]) {
          assert.deepEqual(await sent(parent, kind), [0, 0], `${parent} ${kind}`);
        }
      }
    });

    it("refused: a refused sign-up sends nothing", async () => {
      await db.query("update tasks set status = 'closed' where id = $1", [TASK_P]);
      const result = await signUp(ACCOUNT_A, TASK_P);
      assert.equal(result.code, "DUTY_CLOSED");
      await nobodyElse({ notices: 0, emails: 0 });
    });

    it("out of reach: no other family, and nobody of the first community's seeded families, is told about family A's duty", async () => {
      assert.equal((await signUp(ACCOUNT_A, TASK_P)).state, "success");
      assert.equal((await assign(SUPER_ADMIN, FAMILY_A, TASK_Q)).state, "success");
      for (const parent of [PARENT_B, PARENT_ROW_F1, PARENT_ROW_F2]) {
        const count = (
          await db.query(
            "select count(*)::int as n from notifications n where n.parent_id = $1 and n.task_id = any ($2::uuid[])",
            [parent, [TASK_P, TASK_Q]],
          )
        ).rows[0].n as number;
        assert.equal(count, 0, parent);
      }
      await nobodyElse({ notices: 4, emails: 4 });
    });

    it("outdated screen: a sign-up sent from a page whose duty has since been closed is refused and sends nothing", async () => {
      const version = await taskVersion(TASK_P);
      await db.query("update tasks set status = 'closed' where id = $1", [TASK_P]);
      // Closing the duty raises its version, so the page's version is stale.
      const result = await signUp(ACCOUNT_A, TASK_P, { version });
      assert.deepEqual([result.state, result.code], ["invalidated", "DUTY_VERSION_STALE"]);
      await nobodyElse({ notices: 0, emails: 0 });
    });

    it("repeated click: the same sign-up key replayed adds no notice and no e-mail; an administrator's command replayed adds none either (FR5.5)", async () => {
      const key = nextKey("qa36-again");
      const version = await taskVersion(TASK_P);
      assert.equal((await signUp(ACCOUNT_A, TASK_P, { key, version })).state, "success");
      const again = await signUp(ACCOUNT_A, TASK_P, { key, version });
      assert.equal(again.code, "replayed");
      const assignKey = nextKey("qa36-as-again");
      const assignVersion = await taskVersion(TASK_Q);
      for (let i = 0; i < 2; i += 1) {
        await as(SUPER_ADMIN, "assignment_assign($1, $2, $3, $4)", [
          assignKey,
          TASK_Q,
          FAMILY_A,
          assignVersion,
        ]);
      }
      for (const parent of [PARENT_A, PARENT_A2]) {
        assert.deepEqual(await sent(parent, "sign_up_confirmed"), [1, 1], parent);
        assert.deepEqual(await sent(parent, "assigned_by_admin"), [1, 1], parent);
      }
    });

    it("repeated click: signing up, having the place cancelled and signing up again gives two sign-up e-mails, one per event (FR5.5)", async () => {
      assert.equal((await signUp(ACCOUNT_A, TASK_P)).state, "success");
      const place = (await placeOf(FAMILY_A, TASK_P))!;
      const request = await as(ACCOUNT_A, "cancellation_request($1, $2, $3, $4)", [
        nextKey("qa36-cr"),
        place.id,
        place.version,
        null,
      ]);
      assert.equal(request.state, "success", JSON.stringify(request));
      const requestVersion = (
        await db.query("select version from change_requests where id = $1", [request.reference])
      ).rows[0].version as number;
      const decided = await as(SUPER_ADMIN, "cancellation_decide($1, $2, $3, $4)", [
        nextKey("qa36-cd"),
        request.reference,
        true,
        requestVersion,
      ]);
      assert.equal(decided.state, "success", JSON.stringify(decided));
      assert.equal(await placeOf(FAMILY_A, TASK_P), undefined, "the place is gone");
      assert.equal((await signUp(ACCOUNT_A, TASK_P)).state, "success");
      for (const parent of [PARENT_A, PARENT_A2]) {
        assert.deepEqual(await sent(parent, "sign_up_confirmed"), [2, 2], parent);
      }
    });

    it("two at once: two families signing up for the same duty at the same moment each get only their own notices and e-mails", async () => {
      const version = await taskVersion(TASK_P);
      const [holder, waiter] = [await openDatabase(), await openDatabase()];
      try {
        await useSchema(holder, schema);
        await useSchema(waiter, schema);
        const held = await callAndHold(holder, schema, ACCOUNT_A, "duty_sign_up($1, $2, $3)", [
          nextKey("qa36-first"),
          TASK_P,
          version,
        ]);
        const second = signUp(ACCOUNT_B, TASK_P, { client: waiter, version: version + 1 });
        await waitUntilBlocked(db, waiter);
        await holder.query("commit");
        assert.equal(held.state, "success", JSON.stringify(held));
        const answer = await second;
        assert.equal(answer.state, "success", JSON.stringify(answer));
      } finally {
        await holder.query("rollback");
        await holder.end();
        await waiter.end();
      }
      for (const parent of [PARENT_A, PARENT_A2, PARENT_B]) {
        assert.deepEqual(await sent(parent, "sign_up_confirmed"), [1, 1], parent);
      }
      const crossed = (
        await db.query(
          `select count(*)::int as n from notifications n join parents p on p.id = n.parent_id
             join assignments a on a.task_id = n.task_id and a.family_id = p.family_id and a.status <> 'removed'
            where n.task_id = $1`,
          [TASK_P],
        )
      ).rows[0].n as number;
      assert.equal(crossed, 3, "every notice went to a parent of the family that holds the place");
      await nobodyElse({ notices: 3, emails: 3 });
    });
  });
}
