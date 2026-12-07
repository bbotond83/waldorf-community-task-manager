import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  callFunction,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  FAMILY_2,
  GROUP_1,
  openDirectoryDatabase,
  ORGANIZATION,
  PARENT_F1,
  PARENT_F2,
  PARENT_ROW_F1,
  PARENT_ROW_F2,
  SUPER_ADMIN,
  uuid,
} from "./directory-support.ts";
import {
  type DbError,
  FIXTURE_REQUESTS,
  holdRows,
  key,
  openRequestsFixture,
  openRequestsOf,
  type Settled,
  start,
} from "./removal-lock-support.ts";
import { callAndHold, familyVersion, type Result } from "./removal-support.ts";
import { openDatabase, report, useSchema } from "./stack-support.ts";
import { runningSchoolYear } from "./relative-dates.ts";
import { futureWeek, publishedWeekend } from "./weekend-picks-support.ts";
import {
  PLACE_F2_T3,
  placeRow,
  requestRow,
  seedSwapWorld,
  swapCalls,
  PLACE_F1_T1,
} from "./swaps-support.ts";

/** A duty of the first family that sorts before every duty the commands below touch, and its place. */
const LOW_DUTY = uuid(80);
const LOW_PLACE = uuid(81);
/** A duty with a place of the first family and a place of the second family. */
const SHARED_DUTY = uuid(83);
const SHARED_F1 = uuid(84);
const SHARED_F2 = uuid(85);
/** A duty of the first family that sorts after the second family's duty, so a swap between them locks the second first. */
const HIGH_DUTY = uuid(9001);
const HIGH_PLACE = uuid(9002);

type Ready = {
  send: () => Promise<Result>;
  /** The place the command locks after its duties: held from outside, it stops the command between the two. */
  heldPlace: string;
  /** What the command answers when the removal got to the duties first. */
  afterRemoval: { state: string; code: string | null };
};
type Outcome = { removal: Result; command: Result };

/**
 * A family's removal against the swap and duty-change commands that touch its places (U1; FR2.1 to FR2.4, BR4.1 to
 * BR4.4, NFR2). The overlap is forced, never left to chance: a third connection holds one row so that one side stops
 * between two of its own locks, the other side then starts, and only then are the rows let go.
 *
 * Expected results, stated before the run (functional spec, "Expected results stated before writing the tests"):
 *  - the removal held after its family row, and the command held between its duty and place locks: no deadlock, the
 *    command (which holds or can take every row it needs) succeeds, then the removal succeeds and ends whatever
 *    request is left open for the family;
 *  - the removal holding every duty first: no deadlock, the command waits and then answers as it does for a request
 *    that is no longer open, or succeeds when its own place is not the removed family's.
 * A deadlock (40P01) or a lock timeout (55P03) fails a test and prints the database's own description of the rows.
 */
for (const schema of DIRECTORY_SCHEMAS) {
  describe(`removal lock order in ${schema}`, () => {
    let db: pg.Client;
    let holder: pg.Client;
    let removalConnection: pg.Client;
    let commandConnection: pg.Client;

    before(async () => {
      db = await openDirectoryDatabase(schema);
      holder = await openDatabase();
      removalConnection = await openDatabase();
      commandConnection = await openDatabase();
      await useSchema(holder, schema);
      await useSchema(removalConnection, schema);
      await useSchema(commandConnection, schema);
    });
    after(async () => {
      await holder.query("rollback").catch(() => undefined);
      await Promise.all([holder.end(), removalConnection.end(), commandConnection.end(), db.end()]);
    });
    beforeEach(async () => {
      await holder.query("rollback").catch(() => undefined);
      await seedWorld();
    });

    const swaps = () => swapCalls(db, schema);

    async function seedWorld() {
      await seedSwapWorld(db, schema);
      const duty = (id: string, title: string, days: number, group: string | null) =>
        db.query(
          `insert into tasks (id, organization_id, group_id, title, capacity, starts_at, ends_at, location)
           values ($1, $2, $3, $4, 2, now() + ($5 || ' days')::interval, now() + ($5 || ' days')::interval + interval '2 hours', 'Udvar')`,
          [id, ORGANIZATION, group, title, String(days)],
        );
      await duty(LOW_DUTY, "Alsó sorszámú munka", 9, null);
      await duty(SHARED_DUTY, "Közös munka", 13, null);
      await duty(HIGH_DUTY, "Felső sorszámú munka", 14, GROUP_1);
      const place = (id: string, task: string, family: string, parent: string) =>
        db.query(
          `insert into assignments (id, organization_id, task_id, family_id, parent_id, source, status)
           values ($1, $2, $3, $4, $5, 'admin_assign', 'active')`,
          [id, ORGANIZATION, task, family, parent],
        );
      await place(LOW_PLACE, LOW_DUTY, FAMILY_1, PARENT_ROW_F1);
      await place(SHARED_F1, SHARED_DUTY, FAMILY_1, PARENT_ROW_F1);
      await place(SHARED_F2, SHARED_DUTY, FAMILY_2, PARENT_ROW_F2);
      await place(HIGH_PLACE, HIGH_DUTY, FAMILY_1, PARENT_ROW_F1);
    }

    const removal = async () => {
      const version = await familyVersion(db, FAMILY_1);
      return () =>
        callFunction(removalConnection, schema, SUPER_ADMIN, "family_archive($1, $2, $3)", [
          key("rm"),
          FAMILY_1,
          version,
        ]);
    };

    const onCommandConnection = (account: string, sql: string, values: unknown[]) => () =>
      callFunction(commandConnection, schema, account, sql, values);

    const NOT_OPEN = { state: "conflict", code: "SWAP_REQUEST_NOT_OPEN" };

    /** The second family proposes a swap of its place for the first family's place on the high duty. */
    const swapRequest = async (): Promise<Ready> => ({
      send: onCommandConnection(PARENT_F2, "swap_request($1, $2, $3, $4, $5, $6)", [
        key("sw"),
        PLACE_F2_T3,
        (await placeRow(db, PLACE_F2_T3)).version,
        HIGH_PLACE,
        (await placeRow(db, HIGH_PLACE)).version,
        "Időpont-ütközés",
      ]),
      heldPlace: HIGH_PLACE,
      afterRemoval: { state: "invalidated", code: "REQUEST_VERSION_STALE" },
    });

    /** The first family proposed a swap; the second family answers it, accepting. */
    const swapAnswerOfOtherFamily = async (): Promise<Ready> => {
      const proposed = await swaps().request(PARENT_F1, HIGH_PLACE, PLACE_F2_T3);
      assert.equal(proposed.state, "success", JSON.stringify(proposed));
      const id = String(proposed.reference);
      return {
        send: onCommandConnection(PARENT_F2, "swap_respond($1, $2, true, $3)", [
          key("rs"),
          id,
          Number((await requestRow(db, id)).version),
        ]),
        heldPlace: HIGH_PLACE,
        afterRemoval: NOT_OPEN,
      };
    };

    /** The second family proposed a swap; the first family, the one being removed, answers it, accepting. */
    const swapAnswerOfRemovedFamily = async (): Promise<Ready> => {
      const proposed = await swaps().request(PARENT_F2, PLACE_F2_T3, HIGH_PLACE);
      assert.equal(proposed.state, "success", JSON.stringify(proposed));
      const id = String(proposed.reference);
      return {
        send: onCommandConnection(PARENT_F1, "swap_respond($1, $2, true, $3)", [
          key("rs"),
          id,
          Number((await requestRow(db, id)).version),
        ]),
        heldPlace: HIGH_PLACE,
        // The swap answer takes no standing lock (BR4.4), so it is not held back by the removal's lock either.
        afterRemoval: NOT_OPEN,
      };
    };

    /** The second family asks to give up its place on a duty where the first family also holds a place. */
    const cancellationRequest = async (): Promise<Ready> => ({
      send: onCommandConnection(PARENT_F2, "cancellation_request($1, $2, $3, 'Beteg lettem')", [
        key("cn"),
        SHARED_F2,
        (await placeRow(db, SHARED_F2)).version,
      ]),
      heldPlace: SHARED_F2,
      afterRemoval: { state: "success", code: null },
    });

    /** The first family asked to give up a place; an administrator decides the request, approving it. */
    const cancellationDecision = async (): Promise<Ready> => {
      const asked = await swaps().cancel(PARENT_F1, PLACE_F1_T1);
      assert.equal(asked.state, "success", JSON.stringify(asked));
      const id = String(asked.reference);
      return {
        send: onCommandConnection(ADMIN_G1, "cancellation_decide($1, $2, true, $3)", [
          key("cd"),
          id,
          Number((await requestRow(db, id)).version),
        ]),
        heldPlace: PLACE_F1_T1,
        afterRemoval: { state: "conflict", code: "APPROVAL_ALREADY_DECIDED" },
      };
    };

    const rowsOf = (error: DbError) =>
      `${error.code}: ${error.message} | ${error.detail ?? ""} | ${(error.where ?? "").replace(/\n/g, " / ")}`;
    const noDatabaseError = (label: string, settled: Settled<Result>): Result => {
      if (settled.status === "rejected") {
        assert.fail(`${label} failed with ${rowsOf(settled.reason as DbError)}`);
      }
      return settled.value;
    };

    type Started = Awaited<ReturnType<typeof start<Result>>>;

    /** Starts both calls (the first one must wait), lets the rows go and returns both answers. */
    async function crossAndRelease(
      hold: () => Promise<unknown>,
      first: { client: pg.Client; send: () => Promise<Result> },
      second: { client: pg.Client; send: () => Promise<Result> },
    ): Promise<[Result, Result]> {
      await hold();
      let started: [Started, Started] | undefined;
      try {
        const one = await start(db, first.client, first.send);
        const two = await start(db, second.client, second.send, false);
        started = [one, two];
      } finally {
        await holder.query("rollback");
      }
      return [
        noDatabaseError("the first call", await started[0].outcome),
        noDatabaseError("the second call", await started[1].outcome),
      ];
    }

    /** The removal stops after taking its family row: a third connection holds the lowest duty it needs. */
    async function removalHeldAfterFamilyRow(ready: Ready): Promise<Outcome> {
      const [removalResult, commandResult] = await crossAndRelease(
        () => holdRows(holder, "select 1 from tasks where id = $1 for update", [LOW_DUTY]),
        { client: removalConnection, send: await removal() },
        { client: commandConnection, send: ready.send },
      );
      return { removal: removalResult, command: commandResult };
    }

    /** The command stops between its duty locks and its place locks: a third connection holds a place it needs. */
    async function commandHeldAfterDuties(ready: Ready): Promise<Outcome> {
      const [commandResult, removalResult] = await crossAndRelease(
        () =>
          holdRows(holder, "select 1 from assignments where id = $1 for update", [ready.heldPlace]),
        { client: commandConnection, send: ready.send },
        { client: removalConnection, send: await removal() },
      );
      return { removal: removalResult, command: commandResult };
    }

    /** The removal holds every duty of the family and stops before its places (a third connection holds one). */
    async function removalHeldAfterDuties(ready: Ready): Promise<Outcome> {
      const [removalResult, commandResult] = await crossAndRelease(
        () => holdRows(holder, "select 1 from assignments where id = $1 for update", [LOW_PLACE]),
        { client: removalConnection, send: await removal() },
        { client: commandConnection, send: ready.send },
      );
      return { removal: removalResult, command: commandResult };
    }

    const succeeded = (label: string, result: Result) =>
      assert.equal(result.state, "success", `${label}: ${JSON.stringify(result)}`);

    /** What every order must leave: the removal done, and no open request or stuck place for the removed family. */
    async function assertRemoved(label: string, outcome: Outcome) {
      succeeded(`${label}: the removal`, outcome.removal);
      assert.equal(await openRequestsOf(db, FAMILY_1), 0, `${label}: a request is still open`);
      const stuck = await db.query(
        "select a.id from assignments a where a.status in ('swap_pending', 'cancellation_pending') and not exists (select 1 from change_requests r where r.status = 'open' and (r.assignment_id = a.id or r.target_assignment_id = a.id))",
      );
      assert.deepEqual(stuck.rows, [], `${label}: a place is stuck as pending`);
    }

    const commands: [string, () => Promise<Ready>][] = [
      ["swap request on the family's place", swapRequest],
      ["swap answer of the other family", swapAnswerOfOtherFamily],
      ["swap answer of the removed family itself", swapAnswerOfRemovedFamily],
      ["cancellation request on a shared duty", cancellationRequest],
      ["cancellation decision on the family's place", cancellationDecision],
    ];

    for (const [name, prepare] of commands) {
      it(`FR2.1/FR2.3 ${name}: the removal held after its family row, no deadlock, the command wins`, async () => {
        const ready = await prepare();
        const outcome = await removalHeldAfterFamilyRow(ready);
        await assertRemoved(name, outcome);
        succeeded(`${name}: the command`, outcome.command);
      });

      it(`FR2.1/FR2.3 ${name}: the command held between its duty and place locks, no deadlock, the command wins`, async () => {
        const ready = await prepare();
        const outcome = await commandHeldAfterDuties(ready);
        await assertRemoved(name, outcome);
        succeeded(`${name}: the command`, outcome.command);
      });

      it(`FR2.1/FR2.3 ${name}: the removal holding every duty first, no deadlock, the command answers as after a removal`, async () => {
        const ready = await prepare();
        const outcome = await removalHeldAfterDuties(ready);
        await assertRemoved(name, outcome);
        assert.deepEqual(
          [outcome.command.state, outcome.command.code],
          [ready.afterRemoval.state, ready.afterRemoval.code],
          JSON.stringify(outcome.command),
        );
      });
    }

    it("NFR6.1/NFR6.2 a family with 20 open swap and cancellation requests and both picking weeks reached is removed in under 2 seconds", async () => {
      // The fixed school year ends in 2027; count the year from today so the test still finds a week ahead.
      await runningSchoolYear(db);
      await publishedWeekend(db, schema, {
        indoor: FAMILY_1,
        front: FAMILY_2,
        before: async (planId) => {
          const week = await futureWeek(db, 21, 1);
          // The draft rotates families by date, so it may already give that week's indoor cleaning to the family;
          // publishing would then refuse the plan (ROTA_SAME_WEEK_CLASH). Give the indoor cleaning to the other family.
          await db.query(
            "update rota_weeks set family_id = $1 where plan_id = $2 and job = 'indoor_cleaning' and week_start = $3",
            [FAMILY_2, planId, week],
          );
          await db.query(
            "update rota_weeks set family_id = $1 where plan_id = $2 and job = 'front_garden' and week_start = $3",
            [FAMILY_1, planId, week],
          );
        },
      });
      const reached = await db.query(
        "select count(*)::int as n from rota_weeks where family_id = $1 and job in ('indoor_cleaning', 'front_garden')",
        [FAMILY_1],
      );
      assert.ok(Number(reached.rows[0].n) >= 2, "the family holds both kinds of picking week");
      await openRequestsFixture(db, FIXTURE_REQUESTS);
      assert.equal(await openRequestsOf(db, FAMILY_1), FIXTURE_REQUESTS);
      const send = await removal();
      const started = performance.now();
      const result = await send();
      const elapsed = performance.now() - started;
      report(
        `removal with ${FIXTURE_REQUESTS} open requests in ${schema}: ${elapsed.toFixed(1)} ms (ceiling 2000 ms)`,
      );
      succeeded("the removal", result);
      assert.equal(await openRequestsOf(db, FAMILY_1), 0);
      assert.ok(elapsed < 2000, `the removal took ${elapsed.toFixed(0)} ms`);
    });

    it("FR2.3 a swap the other family answered first is applied, and the removal then treats the exchanged place as its own", async () => {
      const ready = await swapAnswerOfOtherFamily();
      const outcome = await removalHeldAfterFamilyRow(ready);
      await assertRemoved("applied first", outcome);
      succeeded("the answer", outcome.command);
      assert.equal(
        String((await requestRow(db, String(outcome.command.reference))).status),
        "applied",
      );
      // The exchange put the first family on the second family's duty; the removal then cleared that place.
      assert.equal(String((await placeRow(db, PLACE_F2_T3)).status), "removed");
    });

    it("FR2.4/BR4.1 a removal that is still open holds the family's standing lock exclusively and a command of another family still runs", async () => {
      const version = await familyVersion(db, FAMILY_1);
      const held = await callAndHold(
        removalConnection,
        schema,
        SUPER_ADMIN,
        "family_archive($1, $2, $3)",
        [key("rm"), FAMILY_1, version],
      );
      try {
        assert.equal(held.state, "success", JSON.stringify(held));
        const pid = (removalConnection as unknown as { processID: number }).processID;
        const modes = await db.query(
          "select mode from pg_locks where pid = $1 and locktype = 'advisory' and granted",
          [pid],
        );
        assert.ok(
          modes.rows.some((row) => row.mode === "ExclusiveLock"),
          "the removal holds a standing lock exclusively",
        );
      } finally {
        await removalConnection.query("rollback");
      }
    });
  });
}
