import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  callFunction,
  DEACTIVATED,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  FAMILY_NO_GROUP,
  GROUP_1,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  OTHER_ADMIN,
  PARENT_F2,
  SUPER_ADMIN,
  TEACHER_G1,
  uuid,
} from "./directory-support.ts";
import { OFFSET_VARIABLE } from "../../scripts/db/moved-clock-preload.ts";
import { RUN_KEY_VALUES } from "./fingerprint-support.ts";
import { auditEvents, count } from "./identity-support.ts";
import { dayOffset, insertOccurrence } from "./recurring-support.ts";
import {
  callAndHold,
  DUTY_FREE,
  DUTY_PAST,
  familyVersion,
  refusedWith,
  type Result,
  removeFamily,
  SCHEDULE_OF_GROUP,
  seedRemovalWorld,
  snapshot,
  succeeded,
  waitUntilBlocked,
} from "./removal-support.ts";
import { openDatabase, report, useSchema as selectSchema } from "./stack-support.ts";

/**
 * Data safety U3, FR7: the data protection list shows what a run will really do, and a run that would do something
 * else refuses and changes nothing (BR5.1 to BR5.4, NFR1.1, NFR2.1, NFR6.1 to NFR6.13).
 *
 * The fixed list of must-have tests, by test name prefix: allowed, refused, out of reach, outdated screen, repeated
 * click, two at once. The extra cases are the trial leaving nothing behind (rows, audit rows, notices, locks, a forced
 * failure, a statement timeout), the cap and its order, the past-the-cap refusal and the time bound.
 *
 * The list is one call and keeps no lock after it: the trial's locks end with its block. So "the list held first" is
 * tested as "no lock is left behind", and "the other command held first" as the trial skipping a busy family.
 */

/** The family with no places and no history, and its invented parent. */
const LONELY_PARENT = uuid(97001);
/** The occurrence the lonely parent skipped: the family's only reference. */
const OCC_LONELY = uuid(97011);
/** Invented families for the cap, oldest id first. */
const CAP_FAMILY = (n: number) => uuid(97100 + n);
const CAP_PARENT = (n: number) => uuid(97200 + n);
const CAP_OCC = (n: number) => uuid(97300 + n);
const PLACE_LONELY = uuid(97021);

type Item = { family_id: string; version: number; state: string; blockers: string[] };

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`lifecycle outcome in ${schema}`, () => {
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
    const list = (account = SUPER_ADMIN, state: string | null = null, client = db) =>
      call(account, "lifecycle_list($1)", [state], client);
    const itemsOf = (result: Result) => result.items as Item[];
    const stateOf = (result: Result, family: string) =>
      itemsOf(result).find((item) => item.family_id === family)?.state;
    const run = async (
      family: string,
      options: {
        account?: string;
        key?: string;
        version?: number;
        confirmed?: boolean | null;
        expected?: string | null;
        client?: pg.Client;
      } = {},
    ) =>
      call(
        options.account ?? SUPER_ADMIN,
        "lifecycle_run($1, $2, $3, $4, $5, $6, $7)",
        [
          options.key ?? nextKey("out"),
          family,
          options.version ?? (await familyVersion(db, family)),
          options.confirmed === undefined ? true : options.confirmed,
          ...RUN_KEY_VALUES,
          options.expected ?? null,
        ],
        options.client ?? db,
      );
    const removedLongAgo = async (family: string) => {
      succeeded(await removeFamily(db, schema, family));
      await db.query("update families set archived_at = now() - interval '40 days' where id = $1", [
        family,
      ]);
    };
    /** The lonely family: a parent and one skipped occurrence, which is the only thing that points at it. */
    const lonelyWithSkippedRow = async () => {
      await db.query(
        "insert into parents (id, organization_id, family_id, display_name) values ($1, $2, $3, 'Csoport Géza')",
        [LONELY_PARENT, ORGANIZATION, FAMILY_NO_GROUP],
      );
      await insertOccurrence(db, {
        id: OCC_LONELY,
        schedule: SCHEDULE_OF_GROUP,
        due: await dayOffset(db, -6),
        status: "skipped",
        skippedBy: LONELY_PARENT,
      });
    };
    /** History the steps leave alone: a done place of the lonely parent. It turns "delete" into "anonymise". */
    const addKeptHistory = (client: pg.Client = db) =>
      client.query(
        `insert into assignments (id, organization_id, task_id, family_id, parent_id, source, status, done_at, done_by)
         values ($1, $2, $3, $4, $5, 'admin_assign', 'active', now(), $5)`,
        [PLACE_LONELY, ORGANIZATION, DUTY_PAST, FAMILY_NO_GROUP, LONELY_PARENT],
      );
    const plain = async (family: string) =>
      (await db.query("select lifecycle_family_still_referenced($1) as r", [family])).rows[0]
        .r as boolean;
    /** Every row of every table, to show that a read or a refusal left nothing behind. */
    const everything = () => snapshot(db, schema);

    // ---- allowed ---------------------------------------------------------------------------------------------

    it("allowed: the list matches the run for a family that is deleted and one that is anonymised (BR5.1)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      await removedLongAgo(FAMILY_1);
      const shown = await list();
      assert.equal(stateOf(shown, FAMILY_1), "eligible-anonymize");
      assert.equal(stateOf(shown, FAMILY_NO_GROUP), "eligible-delete");
      const anonymised = succeeded(await run(FAMILY_1, { expected: "anonymized" }));
      assert.equal(anonymised.outcome, "anonymized");
      const deleted = succeeded(await run(FAMILY_NO_GROUP, { expected: "deleted" }));
      assert.equal(deleted.outcome, "deleted");
      assert.equal(await count(db, "families", `id = '${FAMILY_NO_GROUP}'`), 0);
    });

    it("allowed: a family whose only reference is a row its parent skipped is shown as delete and run as delete (BR5.1, BR7.2, NFR6.9)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      // The archive keeps the row's link, because the family can still be restored (D7); the plain check sees it.
      const archived = (
        await db.query(
          "select skipped_by_parent_id, skipped_by_removed from recurring_occurrences where id = $1",
          [OCC_LONELY],
        )
      ).rows[0];
      assert.deepEqual(
        [archived.skipped_by_parent_id, archived.skipped_by_removed],
        [LONELY_PARENT, false],
      );
      assert.equal(await plain(FAMILY_NO_GROUP), true, "the plain check says anonymise");
      assert.equal(
        stateOf(await list(), FAMILY_NO_GROUP),
        "eligible-delete",
        "the trial says delete",
      );
      const result = succeeded(await run(FAMILY_NO_GROUP, { expected: "deleted" }));
      assert.equal(result.outcome, "deleted");
      const row = (
        await db.query(
          "select skipped_by_parent_id, skipped_by_account_id, skipped_by_removed from recurring_occurrences where id = $1",
          [OCC_LONELY],
        )
      ).rows[0];
      assert.deepEqual(
        [row.skipped_by_parent_id, row.skipped_by_account_id, row.skipped_by_removed],
        [null, null, true],
        "the row keeps only the removed flag",
      );
    });

    it("allowed: a call without an expected outcome runs as before (BR5.4)", async () => {
      await removedLongAgo(FAMILY_1);
      const result = succeeded(await run(FAMILY_1));
      assert.equal(result.outcome, "anonymized");
    });

    // ---- refused ---------------------------------------------------------------------------------------------

    it("refused: a blocked family is shown blocked without a trial and the run refuses it (BR5.1)", async () => {
      succeeded(await removeFamily(db, schema, FAMILY_1)); // still inside the grace period
      const shown = await list();
      const item = itemsOf(shown).find((entry) => entry.family_id === FAMILY_1)!;
      assert.deepEqual([item.state, item.blockers], ["blocked", ["grace_period"]]);
      const before = await everything();
      assert.deepEqual(
        (await list(SUPER_ADMIN, "blocked")).items,
        [item],
        "the blocked filter needs no trial and gives the same item",
      );
      refusedWith(await run(FAMILY_1, { expected: "anonymized" }), "conflict", "LIFECYCLE_BLOCKED");
      assert.deepEqual(await everything(), before);
    });

    it("refused: an unconfirmed run and an unknown expected outcome change nothing (BR5.3)", async () => {
      await removedLongAgo(FAMILY_1);
      const before = await everything();
      refusedWith(
        await run(FAMILY_1, { confirmed: false, expected: "anonymized" }),
        "conflict",
        "LIFECYCLE_CONFIRMATION_REQUIRED",
      );
      const invalid = await run(FAMILY_1, { expected: "erased" });
      refusedWith(invalid, "validation", "field_invalid");
      assert.equal(invalid.field, "expected_outcome");
      assert.deepEqual(await everything(), before);
    });

    it("refused: a run whose outcome would differ changes nothing, answers both outcomes and leaves the key usable (BR5.3, NFR6.7)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      assert.equal(stateOf(await list(), FAMILY_NO_GROUP), "eligible-delete");
      // Something the steps do not clear came to point at the family after the screen was drawn.
      await addKeptHistory();
      const before = await everything();
      const audit = (await auditEvents(db)).length;
      const key = nextKey("changed");
      const refusal = await run(FAMILY_NO_GROUP, { expected: "deleted", key });
      refusedWith(refusal, "conflict", "LIFECYCLE_OUTCOME_CHANGED");
      assert.deepEqual(
        [refusal.expected_outcome, refusal.actual_outcome],
        ["deleted", "anonymized"],
      );
      assert.deepEqual(await everything(), before, "no step, no audit row, no stored answer");
      assert.equal((await auditEvents(db)).length, audit);
      // The same key with the outcome the run really has goes through: nothing was stored under it.
      const next = succeeded(await run(FAMILY_NO_GROUP, { expected: "anonymized", key }));
      assert.equal(next.outcome, "anonymized");
    });

    // ---- out of reach ----------------------------------------------------------------------------------------

    it("out of reach: only a super admin of the community lists and runs (BR5.1, NFR5.1)", async () => {
      await removedLongAgo(FAMILY_1);
      const before = await everything();
      for (const account of [ADMIN_G1, PARENT_F2, TEACHER_G1]) {
        refusedWith(await list(account), "denied", "authorization_denied");
        refusedWith(
          await run(FAMILY_1, { account, expected: "anonymized" }),
          "denied",
          "authorization_denied",
        );
      }
      refusedWith(await list(DEACTIVATED), "denied", "session_inactive");
      assert.deepEqual(itemsOf(await list(OTHER_ADMIN)), [], "another community sees nothing");
      refusedWith(
        await run(FAMILY_1, { account: OTHER_ADMIN, expected: "anonymized" }),
        "validation",
        "family_not_found",
      );
      assert.deepEqual(await everything(), before);
    });

    it("the one-family read answers the name for a listed family and nothing for any other, for the super admin only (NFR6.2)", async () => {
      const candidate = (account: string, family: string) =>
        call(account, "lifecycle_candidate($1)", [family]);
      const before = await everything();
      // Not removed yet, so not listed.
      assert.equal((await candidate(SUPER_ADMIN, FAMILY_1)).item, null);
      await removedLongAgo(FAMILY_1);
      const shown = (await candidate(SUPER_ADMIN, FAMILY_1)).item as { display_name: string };
      const listed = itemsOf(await list()).find((item) => item.family_id === FAMILY_1) as
        (Item & { display_name: string }) | undefined;
      assert.equal(shown.display_name, listed?.display_name, "the same name as the list shows");
      assert.equal((await candidate(SUPER_ADMIN, uuid(97999))).item, null, "missing");
      assert.equal((await candidate(OTHER_ADMIN, FAMILY_1)).item, null, "another community");
      for (const account of [ADMIN_G1, PARENT_F2, TEACHER_G1]) {
        refusedWith(await candidate(account, FAMILY_1), "denied", "authorization_denied");
      }
      refusedWith(await candidate(DEACTIVATED, FAMILY_1), "denied", "session_inactive");
      succeeded(
        await run(FAMILY_1, {
          expected:
            itemsOf(await list())[0]?.state === "eligible-delete" ? "deleted" : "anonymized",
        }),
      );
      assert.equal((await candidate(SUPER_ADMIN, FAMILY_1)).item, null, "gone after the run");
      assert.notDeepEqual(await everything(), before);
    });

    it("out of reach: nobody but the list calls the trial, and no application role may execute it", async () => {
      const rights = (
        await db.query(
          `select has_function_privilege('authenticated', 'lifecycle_outcome_trial(uuid, timestamptz)', 'execute') as a,
                  has_function_privilege('anon', 'lifecycle_outcome_trial(uuid, timestamptz)', 'execute') as n,
                  has_function_privilege('service_role', 'lifecycle_outcome_trial(uuid, timestamptz)', 'execute') as s,
                  has_function_privilege('public', 'lifecycle_outcome_trial(uuid, timestamptz)', 'execute') as p`,
        )
      ).rows[0];
      assert.deepEqual(rights, { a: false, n: false, s: false, p: false });
    });

    // ---- outdated screen -------------------------------------------------------------------------------------

    it("outdated screen: a changed version is refused before the outcome is looked at (BR5.3)", async () => {
      await removedLongAgo(FAMILY_1);
      const version = await familyVersion(db, FAMILY_1);
      refusedWith(
        await run(FAMILY_1, { version: version - 1, expected: "deleted" }),
        "invalidated",
        "LIFECYCLE_STALE",
      );
      await db.query("update families set version = version + 1 where id = $1", [FAMILY_1]);
      refusedWith(
        await run(FAMILY_1, { version, expected: "anonymized" }),
        "invalidated",
        "LIFECYCLE_STALE",
      );
    });

    // ---- repeated click --------------------------------------------------------------------------------------

    it("repeated click: the same key and outcome replays the stored answer with its outcome; another expected outcome is a reused key (BR5.4, BR5.5)", async () => {
      await removedLongAgo(FAMILY_1);
      const version = await familyVersion(db, FAMILY_1);
      const key = nextKey("click");
      const first = succeeded(await run(FAMILY_1, { key, version, expected: "anonymized" }));
      const after = await everything();
      const again = succeeded(await run(FAMILY_1, { key, version, expected: "anonymized" }));
      assert.equal(again.code, "replayed");
      assert.deepEqual(
        [again.outcome, again.audit_event_id],
        [first.outcome, first.audit_event_id],
        "the stored answer says what happened",
      );
      assert.deepEqual(await everything(), after);
      refusedWith(
        await run(FAMILY_1, { key, version, expected: "deleted" }),
        "conflict",
        "idempotency_key_reused",
      );
      refusedWith(await run(FAMILY_1, { key, version }), "conflict", "idempotency_key_reused");
      assert.deepEqual(await everything(), after);
    });

    // ---- two at once -----------------------------------------------------------------------------------------

    it("two at once: a list read while a run of the same family is open does not wait and sees the plain outcome (NFR2.1)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      const [holder, reader] = [await openDatabase(), await openDatabase()];
      try {
        await selectSchema(holder, schema);
        await selectSchema(reader, schema);
        const version = await familyVersion(db, FAMILY_NO_GROUP);
        const held = await callAndHold(
          holder,
          schema,
          SUPER_ADMIN,
          "lifecycle_run($1, $2, $3, true, $4, $5, 'deleted')",
          [nextKey("held"), FAMILY_NO_GROUP, version, ...RUN_KEY_VALUES],
        );
        const started = Date.now();
        const shown = await list(SUPER_ADMIN, null, reader);
        assert.ok(Date.now() - started < 2500, "the read did not wait for the run");
        // The family row is held, so the trial is skipped and the plain outcome stands (BR5.2).
        assert.equal(stateOf(shown, FAMILY_NO_GROUP), "eligible-anonymize");
        await holder.query("commit");
        assert.equal(succeeded(held).outcome, "deleted");
        assert.equal(stateOf(await list(), FAMILY_NO_GROUP), undefined, "the family is gone");
      } finally {
        await holder.query("rollback");
        await holder.end();
        await reader.end();
      }
    });

    it("two at once: a family held by another command is not tried, and is tried once it is free (BR5.2)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      const [holder, reader] = [await openDatabase(), await openDatabase()];
      try {
        await selectSchema(holder, schema);
        await selectSchema(reader, schema);
        await holder.query("begin");
        await holder.query("select 1 from families where id = $1 for no key update", [
          FAMILY_NO_GROUP,
        ]);
        const started = Date.now();
        assert.equal(
          stateOf(await list(SUPER_ADMIN, null, reader), FAMILY_NO_GROUP),
          "eligible-anonymize",
        );
        assert.ok(Date.now() - started < 2500, "the busy family did not make the read wait");
        await holder.query("commit");
        assert.equal(stateOf(await list(), FAMILY_NO_GROUP), "eligible-delete");
      } finally {
        await holder.query("rollback");
        await holder.end();
        await reader.end();
      }
    });

    it("two at once: two list reads at once agree, neither deadlocks and no lock is left behind (NFR2.1, NFR6.10)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      await removedLongAgo(FAMILY_1);
      const [one, two] = [await openDatabase(), await openDatabase()];
      try {
        await selectSchema(one, schema);
        await selectSchema(two, schema);
        for (let round = 0; round < 3; round += 1) {
          const [first, second] = await Promise.all([
            list(SUPER_ADMIN, null, one),
            list(SUPER_ADMIN, null, two),
          ]);
          succeeded(first);
          succeeded(second);
          // Either read may have found the family busy and shown the plain outcome; the two outcomes the words allow
          // for each family are the only ones, and a read never fails.
          for (const read of [first, second]) {
            assert.equal(stateOf(read, FAMILY_1), "eligible-anonymize");
            assert.ok(
              ["eligible-delete", "eligible-anonymize"].includes(stateOf(read, FAMILY_NO_GROUP)!),
            );
          }
        }
        await assertNothingLocked(one);
      } finally {
        await one.end();
        await two.end();
      }
    });

    /** Every row the trial takes locks on can be locked at once by another connection: nothing is held. */
    async function assertNothingLocked(client: pg.Client) {
      await client.query("begin");
      try {
        await client.query("set local lock_timeout = '300ms'");
        for (const sql of [
          "select 1 from families for update",
          "select 1 from parents for update",
          "select 1 from tasks for update",
          "select 1 from assignments for update",
          "select 1 from recurring_schedules for update",
          "select 1 from recurring_occurrences for update",
          "select 1 from group_memberships for update",
          "select 1 from accounts for update",
        ]) {
          await client.query(sql);
        }
      } finally {
        await client.query("rollback");
      }
    }

    const assignCall = async (key = nextKey("assign")) => ({
      sql: "assignment_assign($1, $2, $3, $4)",
      values: [
        key,
        DUTY_FREE,
        FAMILY_NO_GROUP,
        (await db.query("select version from tasks where id = $1", [DUTY_FREE])).rows[0]
          .version as number,
      ],
    });

    it("two at once: a place-adding command that arrives while the run is open waits for it and finds the family gone (NFR2.1, BR5.3)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      assert.equal(stateOf(await list(), FAMILY_NO_GROUP), "eligible-delete");
      const version = await familyVersion(db, FAMILY_NO_GROUP);
      const places = await count(db, "assignments");
      const [holder, adder] = [await openDatabase(), await openDatabase()];
      try {
        await selectSchema(holder, schema);
        await selectSchema(adder, schema);
        const held = await callAndHold(
          holder,
          schema,
          SUPER_ADMIN,
          "lifecycle_run($1, $2, $3, true, $4, $5, 'deleted')",
          [nextKey("first"), FAMILY_NO_GROUP, version, ...RUN_KEY_VALUES],
        );
        const { sql, values } = await assignCall();
        const adding = call(SUPER_ADMIN, sql, values, adder);
        await waitUntilBlocked(db, adder);
        await holder.query("commit");
        assert.equal(succeeded(held).outcome, "deleted");
        const answer = await adding;
        assert.deepEqual([answer.state, answer.code], ["validation", "field_invalid"]);
        assert.equal(answer.field, "family_id");
      } finally {
        await holder.query("rollback");
        await holder.end();
        await adder.end();
      }
      assert.equal(await count(db, "assignments"), places, "no place was added");
    });

    it("two at once: a place-adding command that is ahead of the run is refused for the removed family, and the run still deletes (NFR2.1, BR5.3)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      assert.equal(stateOf(await list(), FAMILY_NO_GROUP), "eligible-delete");
      const { sql, values } = await assignCall();
      const answer = await call(SUPER_ADMIN, sql, values);
      assert.deepEqual([answer.state, answer.code], ["validation", "field_invalid"]);
      assert.equal(answer.reason, "archived");
      const result = succeeded(await run(FAMILY_NO_GROUP, { expected: "deleted" }));
      assert.equal(result.outcome, "deleted");
    });

    it("two at once: a run that meets a reference added after the list refuses with the outcome it really has (BR5.3)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      assert.equal(stateOf(await list(), FAMILY_NO_GROUP), "eligible-delete");
      const version = await familyVersion(db, FAMILY_NO_GROUP);
      // A reference that no command may add to a removed family, written directly to show the run's own guard.
      await addKeptHistory();
      const answer = await run(FAMILY_NO_GROUP, { version, expected: "deleted" });
      refusedWith(answer, "conflict", "LIFECYCLE_OUTCOME_CHANGED");
      assert.equal(answer.actual_outcome, "anonymized");
      assert.equal(
        await count(db, "families", `id = '${FAMILY_NO_GROUP}'`),
        1,
        "nothing was removed",
      );
    });

    // ---- the trial leaves nothing behind ---------------------------------------------------------------------

    it("the trial leaves no row, audit row, notice or lock behind (BR5.2, NFR5.2, NFR6.8)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      await removedLongAgo(FAMILY_1);
      const before = await everything();
      const events = (await auditEvents(db)).length;
      const notices = await count(db, "notifications");
      const shown = await list();
      assert.equal(stateOf(shown, FAMILY_NO_GROUP), "eligible-delete", "a trial really ran");
      assert.deepEqual(await everything(), before);
      assert.equal((await auditEvents(db)).length, events);
      assert.equal(await count(db, "notifications"), notices);
      await assertNothingLocked(db);
    });

    it("a trial that fails for any reason shows the plain outcome and still leaves nothing behind (BR5.2, NFR6.8)", async () => {
      await lonelyWithSkippedRow();
      await removedLongAgo(FAMILY_NO_GROUP);
      await removedLongAgo(FAMILY_1);
      await db.query(
        `create function refuse_trial() returns trigger language plpgsql as $$ begin
           raise exception 'injected failure' using errcode = 'XX000'; end $$`,
      );
      await db.query(
        "create trigger refuse_trial before update on recurring_occurrences for each row execute function refuse_trial()",
      );
      try {
        const before = await everything();
        const shown = await list();
        assert.equal(shown.state, "success");
        assert.equal(stateOf(shown, FAMILY_NO_GROUP), "eligible-anonymize", "the plain outcome");
        assert.deepEqual(await everything(), before);
        await assertNothingLocked(db);
      } finally {
        await db.query("drop trigger refuse_trial on recurring_occurrences");
        await db.query("drop function refuse_trial()");
      }
      assert.equal(stateOf(await list(), FAMILY_NO_GROUP), "eligible-delete");
    });

    it("a cancelled query is not hidden: the read fails and nothing stays behind (NFR6.8)", async () => {
      await removedLongAgo(FAMILY_1);
      const [holder, reader] = [await openDatabase(), await openDatabase()];
      try {
        await selectSchema(holder, schema);
        await selectSchema(reader, schema);
        await holder.query("begin");
        await holder.query(
          "select 1 from tasks where id in (select task_id from assignments where family_id = $1) order by id for update",
          [FAMILY_1],
        );
        // The read is cancelled from outside while it waits for the held task, so the test does not depend on a
        // clock (a statement timeout does not fire under the pretend clock of the moved-clock run).
        const reading = list(SUPER_ADMIN, null, reader);
        const rejected = assert.rejects(reading, { code: "57014" });
        await waitUntilBlocked(db, reader);
        const pid = (reader as unknown as { processID: number }).processID;
        await db.query("select pg_cancel_backend($1)", [pid]);
        await rejected;
        await holder.query("rollback");
        succeeded(await list(SUPER_ADMIN, null, reader));
      } finally {
        await holder.query("rollback");
        await holder.end();
        await reader.end();
      }
      await assertNothingLocked(db);
    });

    // ---- the cap, its order and the time bound ---------------------------------------------------------------

    /**
     * `count` invented removed families, family n removed (n + 31) days ago, so the highest n is the oldest. Each has
     * one parent who skipped one occurrence, so the plain check says anonymise and a trial says delete.
     */
    async function cappedFamilies(total: number) {
      for (let n = 0; n < total; n += 1) {
        await db.query(
          `insert into families (id, organization_id, display_name, status, archived_at)
           values ($1, $2, $3, 'archived', now() - ($4 || ' days')::interval)`,
          [CAP_FAMILY(n), ORGANIZATION, `Kitalált család ${n}`, String(31 + n)],
        );
        await db.query(
          "insert into parents (id, organization_id, family_id, display_name, status) values ($1, $2, $3, $4, 'archived')",
          [CAP_PARENT(n), ORGANIZATION, CAP_FAMILY(n), `Kitalált szülő ${n}`],
        );
        await insertOccurrence(db, {
          id: CAP_OCC(n),
          schedule: SCHEDULE_OF_GROUP,
          due: await dayOffset(db, -10 - n),
          status: "skipped",
          skippedBy: CAP_PARENT(n),
        });
      }
    }

    it("the trial runs for at most ten families, the newest removals first; the rest show the plain outcome (BR5.2, NFR6.5)", async () => {
      await cappedFamilies(12);
      const shown = await list();
      const states = Object.fromEntries(itemsOf(shown).map((item) => [item.family_id, item.state]));
      for (let n = 0; n < 10; n += 1) {
        assert.equal(states[CAP_FAMILY(n)], "eligible-delete", `family ${n} was tried`);
      }
      for (const n of [10, 11]) {
        assert.equal(
          states[CAP_FAMILY(n)],
          "eligible-anonymize",
          `family ${n} shows the plain outcome`,
        );
      }
      // The state filter applies to what is shown.
      assert.equal(itemsOf(await list(SUPER_ADMIN, "eligible-delete")).length, 10);
      assert.equal(itemsOf(await list(SUPER_ADMIN, "eligible-anonymize")).length, 2);
    });

    it("a family past the cap is refused once with its real outcome, and the next try with that outcome goes through (NFR6.6)", async () => {
      await cappedFamilies(11);
      const oldest = CAP_FAMILY(10);
      assert.equal(stateOf(await list(), oldest), "eligible-anonymize");
      const before = await everything();
      const refusal = await run(oldest, { expected: "anonymized" });
      refusedWith(refusal, "conflict", "LIFECYCLE_OUTCOME_CHANGED");
      assert.deepEqual(
        [refusal.expected_outcome, refusal.actual_outcome],
        ["anonymized", "deleted"],
      );
      assert.deepEqual(await everything(), before);
      const done = succeeded(await run(oldest, { expected: "deleted" }));
      assert.equal(done.outcome, "deleted");
    });

    // A lock wait that ends by its time limit never ends under the pretend clock of the moved-clock run (the database's
    // timers run on the moved clock), so this test runs in the ordinary runs only.
    it(
      "a read with the busiest family held is bounded: the 3 second budget stops the later trials (NFR6.2)",
      {
        skip: process.env[OFFSET_VARIABLE]
          ? "a lock time limit does not end under the pretend clock"
          : false,
      },
      async () => {
        await cappedFamilies(4);
        // The newest family also holds a future place, so a trial of it needs a task row, which the holder keeps.
        const task = uuid(97031);
        await db.query(
          `insert into tasks (id, organization_id, group_id, title, capacity, starts_at, ends_at, location)
         values ($1, $2, $3, 'Kitalált kerti nap', 2, now() + interval '20 days', now() + interval '20 days 2 hours', 'Kert')`,
          [task, ORGANIZATION, GROUP_1],
        );
        await db.query(
          `insert into assignments (id, organization_id, task_id, family_id, parent_id, source, status)
         values ($1, $2, $3, $4, $5, 'admin_assign', 'active')`,
          [uuid(97032), ORGANIZATION, task, CAP_FAMILY(0), CAP_PARENT(0)],
        );
        const [holder, reader] = [await openDatabase(), await openDatabase()];
        try {
          await selectSchema(holder, schema);
          await selectSchema(reader, schema);
          await holder.query("begin");
          await holder.query("select 1 from tasks where id = $1 for update", [task]);
          const started = Date.now();
          const shown = await list(SUPER_ADMIN, null, reader);
          const elapsed = Date.now() - started;
          report(
            `worst case of one list read with the first trial waiting on a held task: ${elapsed} ms (limit 3000 ms budget + one 5000 ms wait)`,
          );
          assert.equal(shown.state, "success");
          // The first trial waited for its lock for as long as the steps allow (5 seconds), which spent the budget, so
          // the other families were not tried and show the plain outcome.
          assert.ok(elapsed >= 4500 && elapsed < 8000, `took ${elapsed} ms`);
          for (let n = 0; n < 4; n += 1) {
            assert.equal(stateOf(shown, CAP_FAMILY(n)), "eligible-anonymize", `family ${n}`);
          }
        } finally {
          await holder.query("rollback");
          await holder.end();
          await reader.end();
        }
        assert.equal(
          stateOf(await list(), CAP_FAMILY(3)),
          "eligible-delete",
          "and with the lock gone they are tried",
        );
      },
    );

    it("a normal read of ten tried families stays well inside the budget (NFR6.1)", async () => {
      await cappedFamilies(10);
      const times: number[] = [];
      for (let trial = 0; trial < 5; trial += 1) {
        const started = Date.now();
        succeeded(await list());
        times.push(Date.now() - started);
      }
      report(`list read with 10 trials, 5 runs (ms): ${times.join(", ")}`);
      assert.ok(Math.max(...times) < 3000, `the slowest read took ${Math.max(...times)} ms`);
    });
  });
}
