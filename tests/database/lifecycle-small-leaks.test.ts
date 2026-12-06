import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  ADMIN_G2,
  ASSIGNMENT_F1_T1,
  ASSIGNMENT_F2_T3,
  callFunction,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  FAMILY_NO_GROUP,
  FAMILY_OTHER,
  nextKey,
  openDirectoryDatabase,
  PARENT_F1,
  PARENT_F2,
  PARENT_ROW_F1,
  PARENT_ROW_F2,
  SUPER_ADMIN,
  TASK_1,
  TASK_2,
  TEACHER_G1,
  uuid,
} from "./directory-support.ts";
import { RUN_KEY_VALUES } from "./fingerprint-support.ts";
import { count } from "./identity-support.ts";
import { dayOffset, insertOccurrence, insertSchedule, occurrenceRow } from "./recurring-support.ts";
import {
  callAndHold,
  familyVersion,
  GROUP_GARDEN,
  OCC_DONE,
  OCC_SKIPPED_OTHER,
  OCC_SKIPPED_OWN,
  OCC_SWITCHED_OFF,
  parentVersion,
  refusedWith,
  type Result,
  removeFamily,
  removeParent,
  seedRemovalWorld,
  succeeded,
  waitUntilBlocked,
} from "./removal-support.ts";
import { seedRotaWorld, setChangeover, setStanding } from "./rota-full-support.ts";
import { openDatabase, useSchema as selectSchema } from "./stack-support.ts";

/**
 * Data safety U3, FR11: three small leaks (BR6.1, BR7.1 to BR7.3, BR8.1; NFR1.1, NFR2.1, NFR5.3 to NFR5.5).
 *
 * BR6 (the assign wrapper) and BR7 (the recurring-duty rows) carry the fixed list of must-have tests: allowed,
 * refused, out of reach, outdated screen, repeated click, two at once. For BR7 an outdated screen does not apply: the
 * removal that clears the rows checks the version of the removed record itself, which the removal tests of U2 and U14
 * cover; the repeated click case is the removal's own replay. BR8 changes no behaviour and carries one pinning test.
 */

type Answer = Result;
const CHECK_NAME = "recurring_occurrences_skipped_check";

for (const schema of DIRECTORY_SCHEMAS) {
  // ---- BR6: a missing family is not told apart from one out of reach -------------------------------------------
  describe(`small leaks, assigning a duty place in ${schema}`, () => {
    let db: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
      await db.end();
    });
    beforeEach(async () => {
      await seedRotaWorld(db, schema);
      // Task 2 (group 1) starts eleven days from now; the changeover is before that, so a leaving family is refused.
      await db.query("update tasks set capacity = 5 where id = $1", [TASK_2]);
      await setChangeover(db, await days(5));
    });

    const days = (n: number) =>
      db
        .query("select to_char(current_date + $1::integer, 'YYYY-MM-DD') as d", [n])
        .then((r) => String(r.rows[0].d));
    const call = (account: string, sql: string, values: unknown[] = [], client = db) =>
      callFunction(client, schema, account, sql, values);
    const taskVersion = async (task: string) =>
      (await db.query("select version from tasks where id = $1", [task])).rows[0].version as number;
    const assign = async (
      account: string,
      family: string | null,
      options: { task?: string; version?: number; key?: string; client?: pg.Client } = {},
    ) =>
      call(
        account,
        "assignment_assign($1, $2, $3, $4)",
        [
          options.key ?? nextKey("as"),
          options.task ?? TASK_2,
          family,
          options.version ?? (await taskVersion(options.task ?? TASK_2)),
        ],
        options.client ?? db,
      );
    const places = (task: string) =>
      count(db, "assignments", `task_id = '${task}' and status <> 'removed'`);
    const MISSING_FAMILY = uuid(98001);

    it("allowed: a super admin and a coordinator who reaches the group assign as before, standing check included (BR6.1)", async () => {
      assert.equal((await assign(SUPER_ADMIN, FAMILY_NO_GROUP)).state, "success");
      assert.equal((await assign(ADMIN_G1, FAMILY_1)).state, "success");
      await setStanding(db, schema, FAMILY_1, "leaving");
      await db.query("delete from assignments where task_id = $1", [TASK_2]);
      const bySuper = await assign(SUPER_ADMIN, FAMILY_1);
      assert.deepEqual(
        [bySuper.code, bySuper.reason],
        ["DUTY_INELIGIBLE", "leaving_after_changeover"],
        "a super admin is told the reason",
      );
      const byCoordinator = await assign(ADMIN_G1, FAMILY_1);
      assert.deepEqual(
        [byCoordinator.code, byCoordinator.reason],
        ["DUTY_INELIGIBLE", undefined],
        "a coordinator who reaches the group gets the bare code, as before",
      );
      assert.equal(await places(TASK_2), 0);
    });

    it("refused: the rules of the command are unchanged for a coordinator who reaches the group (BR6.1)", async () => {
      assert.equal((await assign(ADMIN_G1, FAMILY_1, { version: 99 })).code, "VERSION_CONFLICT");
      await db.query("update tasks set status = 'cancelled' where id = $1", [TASK_2]);
      assert.equal((await assign(ADMIN_G1, FAMILY_1)).code, "field_invalid");
      assert.equal(await places(TASK_2), 0);
    });

    it("out of reach: a missing, an existing, a leaving and another community's family are answered alike, field by field (BR6.1, NFR5.3)", async () => {
      // The second coordinator does not reach group 1, where task 2 belongs.
      await setStanding(db, schema, FAMILY_1, "leaving");
      const answers: Answer[] = [];
      for (const family of [MISSING_FAMILY, FAMILY_NO_GROUP, FAMILY_1, FAMILY_OTHER]) {
        answers.push(await assign(ADMIN_G2, family));
      }
      const [first, ...rest] = answers;
      assert.deepEqual([first!.state, first!.code], ["denied", "authorization_denied"]);
      for (const answer of rest) {
        assert.deepEqual(
          answer,
          first,
          "the answer for every family has the same fields and values",
        );
      }
      // The same for a task that does not exist, and for a plain parent and a teacher.
      for (const family of [MISSING_FAMILY, FAMILY_1]) {
        const unknownTask = await assign(ADMIN_G2, family, { task: uuid(98002), version: 1 });
        assert.deepEqual(unknownTask, first);
      }
      for (const account of [PARENT_F1, TEACHER_G1]) {
        const denied = await assign(account, MISSING_FAMILY);
        assert.deepEqual(denied, await assign(account, FAMILY_1));
        assert.equal(denied.state, "denied");
      }
      assert.equal(await places(TASK_2), 0, "nothing was assigned");
    });

    it("out of reach: a coordinator who reaches the group is not told about a family of another community (BR6.1)", async () => {
      const missing = await assign(ADMIN_G1, MISSING_FAMILY);
      const foreign = await assign(ADMIN_G1, FAMILY_OTHER);
      assert.deepEqual(foreign, missing);
      assert.equal(foreign.state, "denied");
    });

    it("outdated screen: a changed task version is a version conflict for a reaching coordinator, and denied for one who does not reach (BR6.1)", async () => {
      const version = await taskVersion(TASK_2);
      await db.query(
        "update tasks set updated_at = now(), title = title || ' (új)' where id = $1",
        [TASK_2],
      );
      assert.equal((await assign(ADMIN_G1, FAMILY_NO_GROUP, { version })).code, "VERSION_CONFLICT");
      assert.equal(
        (await assign(ADMIN_G2, FAMILY_NO_GROUP, { version })).code,
        "authorization_denied",
      );
    });

    it("repeated click: the same key assigns once and replays the stored answer (BR6.1)", async () => {
      const key = nextKey("click");
      const version = await taskVersion(TASK_2);
      const first = await assign(ADMIN_G1, FAMILY_NO_GROUP, { key, version });
      assert.equal(first.state, "success", JSON.stringify(first));
      const again = await assign(ADMIN_G1, FAMILY_NO_GROUP, { key, version });
      assert.deepEqual(
        [again.state, again.code, again.reference],
        ["success", "replayed", first.reference],
      );
      assert.equal(await places(TASK_2), 1);
    });

    it("two at once: a family removed during the assign gives the answer of an archived family and no new shape (BR6.1, NFR2.1)", async () => {
      const sequential = await (async () => {
        succeeded(await removeFamily(db, schema, FAMILY_NO_GROUP));
        const answer = await assign(ADMIN_G1, FAMILY_NO_GROUP);
        // Put the world back for the overlapping run.
        await seedRotaWorld(db, schema);
        await db.query("update tasks set capacity = 5 where id = $1", [TASK_2]);
        await setChangeover(db, await days(5));
        return answer;
      })();
      assert.deepEqual([sequential.state, sequential.code], ["validation", "field_invalid"]);
      const [holder, waiter] = [await openDatabase(), await openDatabase()];
      try {
        await selectSchema(holder, schema);
        await selectSchema(waiter, schema);
        const version = await familyVersion(db, FAMILY_NO_GROUP);
        const held = await callAndHold(holder, schema, SUPER_ADMIN, "family_archive($1, $2, $3)", [
          nextKey("rm"),
          FAMILY_NO_GROUP,
          version,
        ]);
        const assigning = assign(ADMIN_G1, FAMILY_NO_GROUP, { client: waiter });
        await waitUntilBlocked(db, waiter);
        await holder.query("commit");
        succeeded(held);
        assert.deepEqual(
          await assigning,
          sequential,
          "the same answer as when the removal came first",
        );
      } finally {
        await holder.query("rollback");
        await holder.end();
        await waiter.end();
      }
      assert.equal(await places(TASK_2), 0);
    });

    it("the other coordinator's denial does not depend on the family's standing either (BR6.1)", async () => {
      await setStanding(db, schema, FAMILY_NO_GROUP, "new");
      const standing = await assign(ADMIN_G2, FAMILY_NO_GROUP);
      assert.deepEqual(standing, await assign(ADMIN_G2, MISSING_FAMILY));
      assert.equal(standing.code, "authorization_denied");
      // The family of the first task's place is irrelevant too.
      assert.equal(
        (await assign(ADMIN_G2, FAMILY_1, { task: TASK_1 })).code,
        "authorization_denied",
      );
      assert.ok(ASSIGNMENT_F1_T1 && ASSIGNMENT_F2_T3);
    });
  });

  // ---- BR7 and BR8: the removal world -----------------------------------------------------------------------------
  describe(`small leaks, recurring-duty rows and the open-request answer in ${schema}`, () => {
    let db: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
      await db.end();
    });
    beforeEach(async () => {
      await seedRemovalWorld(db, schema);
    });

    const call = (account: string, sql: string, values: unknown[] = [], client = db) =>
      callFunction(client, schema, account, sql, values);
    const row = (id: string) => occurrenceRow(db, id).then((r) => r!);
    const idsOf = (r: Awaited<ReturnType<typeof row>>) => [
      r.skipped_by_parent_id,
      r.skipped_by_account_id,
      r.skipped_by_removed,
    ];
    /** Rows that still hold the removed person: by parent, or by an account id with the removed flag. */
    const leaks = (parent: string) =>
      count(
        db,
        "recurring_occurrences",
        `skipped_by_parent_id = '${parent}' or (skipped_by_removed and skipped_by_account_id is not null)`,
      );

    // ---- BR7.1: a parent removed alone ----------------------------------------------------------------------

    it("BR7.1 allowed: removing a parent clears the account id and sets the flag on the rows they skipped, and only those (BR7.1)", async () => {
      assert.deepEqual(idsOf(await row(OCC_SKIPPED_OWN)), [PARENT_ROW_F1, SUPER_ADMIN, false]);
      assert.deepEqual(idsOf(await row(OCC_SWITCHED_OFF)), [PARENT_ROW_F1, SUPER_ADMIN, false]);
      succeeded(await removeParent(db, schema, PARENT_ROW_F1));
      assert.deepEqual(idsOf(await row(OCC_SKIPPED_OWN)), [null, null, true]);
      const off = await row(OCC_SWITCHED_OFF);
      assert.deepEqual(idsOf(off), [null, null, true]);
      assert.equal(off.skipped_reason, "kikapcsolva", "the reason of a switched-off row is kept");
      assert.deepEqual(
        idsOf(await row(OCC_SKIPPED_OTHER)),
        [PARENT_ROW_F2, SUPER_ADMIN, false],
        "another parent's row is untouched",
      );
      const done = await row(OCC_DONE);
      assert.deepEqual(
        [done.status, done.done_by_parent_id, done.done_by_removed],
        ["done", null, true],
      );
      assert.equal(await leaks(PARENT_ROW_F1), 0);
    });

    it("BR7.1 refused: a removal that is refused clears nothing (BR7.1)", async () => {
      const refused = await removeParent(db, schema, PARENT_ROW_F1, ADMIN_G1);
      refusedWith(refused, "denied", "authorization_denied");
      assert.deepEqual(idsOf(await row(OCC_SKIPPED_OWN)), [PARENT_ROW_F1, SUPER_ADMIN, false]);
    });

    it("BR7.1 out of reach: no reader is shown an account id from a skipped row, before or after the removal (BR7.1, NFR5.5)", async () => {
      const readers = [PARENT_F2, ADMIN_G1, SUPER_ADMIN];
      const shown = async () => {
        const texts: string[] = [];
        for (const account of readers) {
          texts.push(
            JSON.stringify(await call(account, "recurring_occurrence_get($1)", [OCC_SKIPPED_OWN])),
          );
        }
        return texts.join("\n");
      };
      for (const text of [
        await shown(),
        (succeeded(await removeParent(db, schema, PARENT_ROW_F1)), await shown()),
      ]) {
        assert.ok(!text.includes(SUPER_ADMIN), "the skipping account is not in any answer");
        assert.ok(!text.includes(PARENT_F1));
      }
      assert.match(await shown(), /korábbi tag/, "the card names a former member only");
    });

    it("BR7.1 repeated click: the same removal key replays and clears nothing twice (BR7.1)", async () => {
      const key = nextKey("rmp");
      const version = await parentVersion(db, PARENT_ROW_F1);
      succeeded(await removeParent(db, schema, PARENT_ROW_F1, SUPER_ADMIN, key, version));
      const after = await row(OCC_SKIPPED_OWN);
      const again = await removeParent(db, schema, PARENT_ROW_F1, SUPER_ADMIN, key, version);
      assert.equal(again.code, "replayed");
      assert.deepEqual(await row(OCC_SKIPPED_OWN), after);
    });

    // ---- BR7.2: the final run of a family ---------------------------------------------------------------------

    it("BR7.2 allowed: the family's final run clears the person and account on the rows its parents skipped, the archive does not (BR7.2)", async () => {
      succeeded(await removeFamily(db, schema, FAMILY_1));
      assert.deepEqual(
        idsOf(await row(OCC_SKIPPED_OWN)),
        [PARENT_ROW_F1, SUPER_ADMIN, false],
        "the archive keeps the link, because the family can still be restored",
      );
      await db.query("update families set archived_at = now() - interval '40 days' where id = $1", [
        FAMILY_1,
      ]);
      const version = await familyVersion(db, FAMILY_1);
      const result = succeeded(
        await call(SUPER_ADMIN, "lifecycle_run($1, $2, $3, true, $4, $5, 'anonymized')", [
          nextKey("run"),
          FAMILY_1,
          version,
          ...RUN_KEY_VALUES,
        ]),
      );
      assert.equal(result.outcome, "anonymized");
      assert.deepEqual(idsOf(await row(OCC_SKIPPED_OWN)), [null, null, true]);
      assert.deepEqual(idsOf(await row(OCC_SWITCHED_OFF)), [null, null, true]);
      assert.deepEqual(idsOf(await row(OCC_SKIPPED_OTHER)), [PARENT_ROW_F2, SUPER_ADMIN, false]);
      assert.equal(await leaks(PARENT_ROW_F1), 0);
    });

    it("BR7.2 refused: a run that is refused clears nothing, the archive step with the flag off is unchanged (BR7.2)", async () => {
      succeeded(await removeFamily(db, schema, FAMILY_1));
      const version = await familyVersion(db, FAMILY_1);
      refusedWith(
        await call(SUPER_ADMIN, "lifecycle_run($1, $2, $3, true, $4, $5, 'anonymized')", [
          nextKey("early"),
          FAMILY_1,
          version,
          ...RUN_KEY_VALUES,
        ]),
        "conflict",
        "LIFECYCLE_BLOCKED",
      );
      assert.deepEqual(idsOf(await row(OCC_SKIPPED_OWN)), [PARENT_ROW_F1, SUPER_ADMIN, false]);
    });

    // ---- BR7.3: the table constraint --------------------------------------------------------------------------

    let scheduleCounter = 0;
    const newSchedule = () =>
      insertSchedule(db, {
        id: uuid(98200 + (scheduleCounter += 1)),
        kind: "group",
        group: GROUP_GARDEN,
        title: "Kitalált munka",
      });
    /** A skipped row written directly, so that a missing account id stays missing. */
    const insertSkipped = async (options: {
      id: string;
      parent?: string | null;
      account?: string | null;
      removed?: boolean;
    }) =>
      db.query(
        `insert into recurring_occurrences (id, organization_id, schedule_id, due_date, status, skipped_reason,
           skipped_at, skipped_by_parent_id, skipped_by_account_id, skipped_by_removed)
         values ($1, (select organization_id from recurring_schedules where id = $2), $2, $3, 'skipped', 'Kitalált ok',
           now(), $4, $5, $6)`,
        [
          options.id,
          await newSchedule(),
          await dayOffset(db, -20),
          options.parent ?? null,
          options.account ?? null,
          options.removed ?? false,
        ],
      );

    it("BR7.3 allowed: a row needs an account id only while the removed flag is false (BR7.3)", async () => {
      await insertSkipped({ id: uuid(98101), account: SUPER_ADMIN });
      await insertSkipped({ id: uuid(98102), account: null, removed: true });
      await insertSkipped({ id: uuid(98103), account: PARENT_F1, parent: PARENT_ROW_F1 });
      assert.equal(
        await count(
          db,
          "recurring_occurrences",
          `id in ('${uuid(98101)}', '${uuid(98102)}', '${uuid(98103)}')`,
        ),
        3,
      );
    });

    it("BR7.3 refused: a skipped row with neither an account id nor the removed flag is refused by the table, and so is a flag with a person (BR7.3)", async () => {
      await assert.rejects(insertSkipped({ id: uuid(98111), account: null }), { code: "23514" });
      await assert.rejects(
        insertSkipped({ id: uuid(98112), account: null, removed: true, parent: PARENT_ROW_F1 }),
        { code: "23514" },
      );
      await assert.rejects(
        db.query("update recurring_occurrences set skipped_by_account_id = null where id = $1", [
          OCC_SKIPPED_OTHER,
        ]),
        { code: "23514" },
        "an update that would leave a row with neither is refused too",
      );
    });

    it("BR7.3 the old check is gone and the named one stands alone (NFR6.13)", async () => {
      const checks = (
        await db.query(
          `select c.conname, pg_get_constraintdef(c.oid) as def from pg_constraint c
            where c.conrelid = 'recurring_occurrences'::regclass and c.contype = 'c'
              and pg_get_constraintdef(c.oid) like '%skipped_by_account_id IS NOT NULL%'`,
        )
      ).rows;
      assert.deepEqual(
        checks.map((check) => check.conname),
        [CHECK_NAME],
      );
      assert.match(String(checks[0].def), /skipped_by_removed/);
    });

    it("BR7.3 the migration's data fix and constraint handle rows in every state (NFR6.13)", async () => {
      const text = readFileSync(
        new URL(
          "../../supabase/migrations/20261084_removal_outcome_and_leaks.sql",
          import.meta.url,
        ),
        "utf8",
      );
      const fix =
        /update recurring_occurrences set skipped_by_account_id = null\s+where [^;]+;/.exec(
          text,
        )?.[0];
      const add = new RegExp(
        `alter table recurring_occurrences add constraint ${CHECK_NAME} check \\([^;]+;`,
      ).exec(text)?.[0];
      assert.ok(fix && add, "the migration holds the fix and the constraint");
      await db.query("begin");
      try {
        await db.query(`alter table recurring_occurrences drop constraint ${CHECK_NAME}`);
        const state = (id: string, account: string | null, removed: boolean) =>
          insertSkipped({ id, account, removed });
        await state(uuid(98121), SUPER_ADMIN, true); // flagged removed, still holds an account id (the old state)
        await state(uuid(98122), null, true); // flagged removed, already clear
        await state(uuid(98123), SUPER_ADMIN, false); // an ordinary skip
        await db.query(fix);
        await db.query(add);
        assert.deepEqual(idsOf(await row(uuid(98121))), [null, null, true]);
        assert.deepEqual(idsOf(await row(uuid(98122))), [null, null, true]);
        assert.deepEqual(idsOf(await row(uuid(98123))), [null, SUPER_ADMIN, false]);
        assert.deepEqual(idsOf(await row(OCC_SKIPPED_OTHER)), [PARENT_ROW_F2, SUPER_ADMIN, false]);
      } finally {
        await db.query("rollback");
      }
    });

    it("BR7.3 guard: every column whose name ends in account_id is known, and the ones that can hold a removed person are handled (NFR5.5)", async () => {
      const found = (
        await db.query(
          `select table_name || '.' || column_name as name from information_schema.columns
            where table_schema = current_schema() and column_name like '%\\_account\\_id' or column_name = 'account_id' and table_schema = current_schema()
            order by 1`,
        )
      ).rows.map((r) => String(r.name));
      // Each column and why it is not a leak of a removed person: the account is erased or kept on purpose, or the
      // column is about the actor of an audit or a right and not about a removed member's own records.
      const known: Record<string, string> = {
        "app_role_grants.granted_by_account_id":
          "who granted; rights of a removed person are ended by the run",
        "audit_events.actor_account_id": "the audit trail keeps the actor's id (NFR4.2)",
        "change_requests.decided_by_account_id": "the deciding administrator, not a removed member",
        "email_change_requests.account_id": "deleted by the run for the erased accounts",
        "idempotency_records.account_id": "the stored answers of the caller",
        "invitations.accepted_account_id": "deleted by the run with the family's invitations",
        "invitations.created_by_account_id": "the inviting administrator",
        "lifecycle_holds.placed_by_account_id": "the administrator who placed a hold",
        "parents.account_id": "cut by the removal and the run",
        "recurring_occurrences.skipped_by_account_id": "cleared with the parent id (BR7.1, BR7.2)",
        "removed_member_accounts.account_id": "the kept link, erased by the run",
        "sign_in_erasures.account_id": "the pending erasure of an account",
      };
      assert.deepEqual(
        found,
        Object.keys(known).sort(),
        "a new column ending in account id needs a decision here",
      );
    });

    // ---- BR7: two at once ----------------------------------------------------------------------------------------

    const openOccurrence = async (id: string) => {
      const schedule = await newSchedule();
      await insertOccurrence(db, { id, schedule, due: await dayOffset(db, 1), status: "open" });
      return (await row(id)).version;
    };
    const skipCall = (id: string, version: number) => ({
      account: PARENT_F1,
      sql: "recurring_occurrence_skip($1, $2, $3, 'Kitalált ok')",
      values: [nextKey("skip"), id, version],
    });

    it("BR7 two at once: a skip that waits for the removal of the same parent is refused, and no row keeps the id (BR7.1, NFR2.1)", async () => {
      const occurrence = uuid(98131);
      const version = await openOccurrence(occurrence);
      const [holder, waiter] = [await openDatabase(), await openDatabase()];
      try {
        await selectSchema(holder, schema);
        await selectSchema(waiter, schema);
        const held = await callAndHold(holder, schema, SUPER_ADMIN, "parent_remove($1, $2, $3)", [
          nextKey("rmp"),
          PARENT_ROW_F1,
          await parentVersion(db, PARENT_ROW_F1),
        ]);
        const call2 = skipCall(occurrence, version);
        const skipping = call(call2.account, call2.sql, call2.values, waiter);
        await waitUntilBlocked(db, waiter);
        await holder.query("commit");
        succeeded(held);
        const answer = await skipping;
        assert.equal(answer.state, "denied", JSON.stringify(answer));
      } finally {
        await holder.query("rollback");
        await holder.end();
        await waiter.end();
      }
      assert.equal((await row(occurrence)).skipped_by_account_id, null);
      assert.equal(await leaks(PARENT_ROW_F1), 0);
    });

    it("BR7 two at once: a removal that waits for the skip of the same parent clears the new row too (BR7.1, NFR2.1)", async () => {
      const occurrence = uuid(98132);
      const version = await openOccurrence(occurrence);
      const [holder, waiter] = [await openDatabase(), await openDatabase()];
      try {
        await selectSchema(holder, schema);
        await selectSchema(waiter, schema);
        const first = skipCall(occurrence, version);
        const held = await callAndHold(holder, schema, first.account, first.sql, first.values);
        const removing = removeParent(waiter, schema, PARENT_ROW_F1);
        await waitUntilBlocked(db, waiter);
        await holder.query("commit");
        succeeded(held);
        succeeded(await removing);
      } finally {
        await holder.query("rollback");
        await holder.end();
        await waiter.end();
      }
      assert.deepEqual(idsOf(await row(occurrence)), [null, null, true]);
      assert.equal(await leaks(PARENT_ROW_F1), 0);
    });

    // ---- BR8: the open-request answer --------------------------------------------------------------------------

    it("BR8.1 pinned: the answer for an already open request holds the code only, no name, reason or family id (BR8.1, NFR5.4)", async () => {
      const answer = await call(PARENT_F2, "swap_request($1, $2, 1, $3, 1)", [
        nextKey("dup"),
        ASSIGNMENT_F2_T3,
        ASSIGNMENT_F1_T1,
      ]);
      assert.deepEqual([answer.state, answer.code], ["conflict", "REQUEST_DUPLICATE"]);
      assert.deepEqual(Object.keys(answer).sort(), ["code", "reference", "state"]);
      assert.equal(answer.reference, null);
      const text = JSON.stringify(answer);
      for (const value of [
        FAMILY_1,
        FAMILY_OTHER,
        PARENT_ROW_F1,
        PARENT_ROW_F2,
        "Fenyő",
        "indok",
      ]) {
        assert.ok(!text.includes(value), `the answer does not hold ${value}`);
      }
    });
  });
}
