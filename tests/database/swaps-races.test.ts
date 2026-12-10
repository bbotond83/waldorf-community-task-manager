import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";
import type pg from "pg";
import {
  ADMIN_G1,
  callFunction,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  FAMILY_2,
  nextKey,
  openDirectoryDatabase,
  PARENT_F1,
  PARENT_F2,
  SUPER_ADMIN,
  YEAR_1,
} from "./directory-support.ts";
import { count } from "./identity-support.ts";
import { FAMILY_ADMIN_G1, FAMILY_SIX } from "./rota-full-support.ts";
import { openDatabase, report, useSchema } from "./stack-support.ts";
import {
  PLACE_AG1_T2,
  PLACE_F1_T1,
  PLACE_F2_T3,
  placeRow,
  requestRow,
  requestVersion,
  seedSwapWorld,
  TASK_1,
} from "./swaps-support.ts";
import {
  pickCommand,
  pickInvariantProblems,
  publishedWeekend,
  slotOf,
  type WeekendWorld,
} from "./weekend-picks-support.ts";

/**
 * Two people at once on the same swap or duty (BR77.1, NFR5): the duty and place locks, taken in one fixed order, let
 * exactly one call win and never leave a place stuck as pending without an open request. Each call has its own connection.
 */
const RUNS = 20;

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`swap races in ${schema}`, () => {
    let db: pg.Client;
    let pool: pg.Client[];
    /** Holds rows to put two calls in a chosen order; it needs the schema on its search path. */
    let holder: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
      pool = await Promise.all(Array.from({ length: 2 }, () => openDatabase()));
      holder = await openDatabase();
      await useSchema(holder, schema);
    });
    after(async () => {
      await holder.end();
      await Promise.all(pool.map((connection) => connection.end()));
      await db.end();
    });
    beforeEach(() => seedSwapWorld(db, schema));

    const call = (index: number, account: string, sql: string, values: unknown[]) =>
      callFunction(pool[index]!, schema, account, sql, values);

    /** No place waits for a request that is not open, and no open request has a place that is not waiting. */
    async function assertConsistent(label: string) {
      const stuck = await db.query(
        "select a.id from assignments a where a.status in ('swap_pending', 'cancellation_pending') and not exists (select 1 from change_requests r where r.status = 'open' and (r.assignment_id = a.id or r.target_assignment_id = a.id))",
      );
      assert.deepEqual(stuck.rows, [], `${label}: a place is stuck`);
      const lost = await db.query(
        "select r.id from change_requests r join assignments a on a.id in (r.assignment_id, r.target_assignment_id) where r.status = 'open' and a.status not in ('swap_pending', 'cancellation_pending')",
      );
      assert.deepEqual(lost.rows, [], `${label}: an open request lost its place`);
    }

    const propose = (
      index: number,
      account: string,
      source: string,
      target: string,
      sv: number,
      tv: number,
    ) =>
      call(index, account, "swap_request($1, $2, $3, $4, $5, 'Ok')", [
        nextKey("race"),
        source,
        sv,
        target,
        tv,
      ]);

    it("lets one of two opposite proposals on the same two places win", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const sv = (await placeRow(db, PLACE_F1_T1)).version;
        const tv = (await placeRow(db, PLACE_F2_T3)).version;
        const answers = await Promise.all([
          propose(0, PARENT_F1, PLACE_F1_T1, PLACE_F2_T3, sv, tv),
          propose(1, PARENT_F2, PLACE_F2_T3, PLACE_F1_T1, tv, sv),
        ]);
        assert.equal(
          answers.filter((a) => a.state === "success").length,
          1,
          `run ${run}: ${JSON.stringify(answers)}`,
        );
        assert.equal(
          Number(
            (await db.query("select count(*) from change_requests where status = 'open'")).rows[0]
              .count,
          ),
          1,
        );
        await assertConsistent(`run ${run}`);
      }
    });

    it("lets one of an acceptance and a withdrawal win", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const made = await propose(
          0,
          PARENT_F1,
          PLACE_F1_T1,
          PLACE_F2_T3,
          (await placeRow(db, PLACE_F1_T1)).version,
          (await placeRow(db, PLACE_F2_T3)).version,
        );
        const id = String(made.reference);
        const answers = await Promise.all([
          call(0, PARENT_F2, "swap_respond($1, $2, true, 1)", [nextKey("race"), id]),
          call(1, PARENT_F1, "swap_withdraw($1, $2)", [nextKey("race"), id]),
        ]);
        assert.equal(
          answers.filter((a) => a.state === "success").length,
          1,
          `run ${run}: ${JSON.stringify(answers)}`,
        );
        const status = String((await requestRow(db, id)).status);
        assert.ok(["applied", "withdrawn"].includes(status), status);
        const owner = (await placeRow(db, PLACE_F1_T1)).family_id;
        assert.equal(owner === FAMILY_2, status === "applied", `run ${run}`);
        await assertConsistent(`run ${run}`);
      }
    });

    it("lets one of an acceptance and an admin reassignment of the same duty win", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const made = await propose(
          0,
          PARENT_F1,
          PLACE_F1_T1,
          PLACE_F2_T3,
          (await placeRow(db, PLACE_F1_T1)).version,
          (await placeRow(db, PLACE_F2_T3)).version,
        );
        const id = String(made.reference);
        const version = (await placeRow(db, PLACE_F1_T1)).version;
        const answers = await Promise.all([
          call(0, PARENT_F2, "swap_respond($1, $2, true, 1)", [nextKey("race"), id]),
          call(1, ADMIN_G1, "duty_reassign($1, $2, $3, $4)", [
            nextKey("race"),
            TASK_1,
            version,
            FAMILY_2,
          ]),
        ]);
        // Whatever the order, every place ends up active with a family and no request is left half done.
        const open = Number(
          (await db.query("select count(*) from change_requests where status = 'open'")).rows[0]
            .count,
        );
        assert.equal(open, 0, `run ${run}: ${JSON.stringify(answers)}`);
        assert.equal((await placeRow(db, PLACE_F1_T1)).status, "active");
        await assertConsistent(`run ${run}`);
      }
    });

    it("lets one of two decisions on the same cancellation win", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const made = await callFunction(
          pool[0]!,
          schema,
          PARENT_F1,
          "cancellation_request($1, $2, $3, 'Beteg')",
          [nextKey("race"), PLACE_F1_T1, (await placeRow(db, PLACE_F1_T1)).version],
        );
        const id = String(made.reference);
        const answers = await Promise.all([
          call(0, ADMIN_G1, "cancellation_decide($1, $2, true, 1)", [nextKey("race"), id]),
          call(1, SUPER_ADMIN, "cancellation_decide($1, $2, false, 1)", [nextKey("race"), id]),
        ]);
        assert.equal(
          answers.filter((a) => a.state === "success").length,
          1,
          `run ${run}: ${JSON.stringify(answers)}`,
        );
        await assertConsistent(`run ${run}`);
      }
    });
    it("lets one of an acceptance and a refusal of the same swap win", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const made = await propose(
          0,
          PARENT_F1,
          PLACE_F1_T1,
          PLACE_F2_T3,
          (await placeRow(db, PLACE_F1_T1)).version,
          (await placeRow(db, PLACE_F2_T3)).version,
        );
        const id = String(made.reference);
        const answers = await Promise.all([
          call(0, PARENT_F2, "swap_respond($1, $2, true, 1)", [nextKey("race"), id]),
          call(1, PARENT_F2, "swap_respond($1, $2, false, 1)", [nextKey("race"), id]),
        ]);
        assert.equal(
          answers.filter((a) => a.state === "success").length,
          1,
          `run ${run}: ${JSON.stringify(answers)}`,
        );
        // A refusal ends the request as "rejected" (reason "declined"); either side may win the race.
        const status = String((await requestRow(db, id)).status);
        assert.ok(["applied", "rejected"].includes(status), `run ${run}: ${status}`);
        await assertConsistent(`run ${run}`);
      }
    });

    it("lets one of a cancellation request and a swap request on the same place win", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const sv = (await placeRow(db, PLACE_F1_T1)).version;
        const tv = (await placeRow(db, PLACE_F2_T3)).version;
        const answers = await Promise.all([
          call(0, PARENT_F1, "cancellation_request($1, $2, $3, 'Beteg')", [
            nextKey("race"),
            PLACE_F1_T1,
            sv,
          ]),
          propose(1, PARENT_F2, PLACE_F2_T3, PLACE_F1_T1, tv, sv),
        ]);
        assert.equal(
          answers.filter((a) => a.state === "success").length,
          1,
          `run ${run}: ${JSON.stringify(answers)}`,
        );
        // Both screens showed the versions before either call, and the loser is still told of the open request.
        const lost = answers.find((a) => a.state !== "success")!;
        assert.deepEqual(
          [lost.state, lost.code],
          ["conflict", "REQUEST_DUPLICATE"],
          `run ${run}: ${JSON.stringify(answers)}`,
        );
        assert.equal(
          Number(
            (await db.query("select count(*) from change_requests where status = 'open'")).rows[0]
              .count,
          ),
          1,
        );
        await assertConsistent(`run ${run}`);
      }
    });

    it("lets one of two reassignments of the same duty win", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const version = (await placeRow(db, PLACE_F1_T1)).version;
        const answers = await Promise.all([
          call(0, ADMIN_G1, "duty_reassign($1, $2, $3, $4)", [
            nextKey("race"),
            TASK_1,
            version,
            FAMILY_2,
          ]),
          call(1, SUPER_ADMIN, "duty_reassign($1, $2, $3, $4)", [
            nextKey("race"),
            TASK_1,
            version,
            FAMILY_SIX,
          ]),
        ]);
        assert.equal(
          answers.filter((a) => a.state === "success").length,
          1,
          `run ${run}: ${JSON.stringify(answers)}`,
        );
        assert.ok(
          answers.some((a) => a.code === "VERSION_CONFLICT"),
          JSON.stringify(answers),
        );
        await assertConsistent(`run ${run}`);
      }
    });

    it("lets one of two reversals of the same applied swap win", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const made = await propose(
          0,
          PARENT_F1,
          PLACE_F1_T1,
          PLACE_F2_T3,
          (await placeRow(db, PLACE_F1_T1)).version,
          (await placeRow(db, PLACE_F2_T3)).version,
        );
        const id = String(made.reference);
        assert.equal(
          (await call(0, PARENT_F2, "swap_respond($1, $2, true, 1)", [nextKey("race"), id])).state,
          "success",
        );
        const appliedVersion = await requestVersion(db, id);
        const answers = await Promise.all([
          call(0, SUPER_ADMIN, "swap_reverse($1, $2, $3)", [nextKey("race"), id, appliedVersion]),
          call(1, SUPER_ADMIN, "swap_reverse($1, $2, $3)", [nextKey("race"), id, appliedVersion]),
        ]);
        assert.equal(
          answers.filter((a) => a.state === "success").length,
          1,
          `run ${run}: ${JSON.stringify(answers)}`,
        );
        assert.equal((await placeRow(db, PLACE_F1_T1)).family_id, FAMILY_1);
        assert.equal(String((await requestRow(db, id)).status), "reversed");
        await assertConsistent(`run ${run}`);
      }
    });

    /** A swap of the first family's place against the given one, proposed on the first connection. */
    async function openSwap(target = PLACE_F2_T3): Promise<string> {
      const made = await propose(
        0,
        PARENT_F1,
        PLACE_F1_T1,
        target,
        (await placeRow(db, PLACE_F1_T1)).version,
        (await placeRow(db, target)).version,
      );
      assert.equal(made.state, "success", JSON.stringify(made));
      return String(made.reference);
    }

    /** Sends both calls at once; which one is sent first changes with every run. */
    async function atOnce<A, B>(
      run: number,
      first: () => Promise<A>,
      second: () => Promise<B>,
    ): Promise<[A, B]> {
      if (run % 2 === 0) return Promise.all([first(), second()]);
      const [b, a] = await Promise.all([second(), first()]);
      return [a, b];
    }

    /** Runs the work while a third connection holds the rows the statement locks, and lets them go afterwards. */
    async function holding<T>(lockRows: string, values: unknown[], work: () => Promise<T>) {
      await holder.query("begin");
      try {
        await holder.query(lockRows, values);
        return await work();
      } finally {
        await holder.query("rollback");
      }
    }

    /**
     * Sends a call and returns once it is waiting for a lock, so the next call is certainly behind it. The call's
     * outcome comes back in a wrapper, to be awaited after the rows are let go. It fails if the call ends without waiting.
     */
    async function queue<T>(index: number, send: () => Promise<T>) {
      let ended = false;
      const outcome = Promise.allSettled([send()]).then(([result]) => {
        ended = true;
        return result!;
      });
      const pid = (pool[index] as unknown as { processID: number }).processID;
      for (let attempt = 0; attempt < 1000; attempt += 1) {
        assert.equal(ended, false, `call ${index} ended without waiting for a lock`);
        const waiting = await db.query(
          "select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'",
          [pid],
        );
        if (waiting.rows.length) return { outcome };
        await setTimeout(5);
      }
      assert.fail(`call ${index} never waited for a lock`);
    }

    const valueOf = <T>(result: PromiseSettledResult<T>): T => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    };

    /**
     * Two calls in flight at once, both waiting for the first family's place, which they both need. In even runs the
     * first call is ahead in the queue, in odd runs the second, so each order runs in half of the repeats. Call `index`
     * runs on connection `index`.
     */
    async function inTurn<A, B>(
      run: number,
      first: () => Promise<A>,
      second: () => Promise<B>,
      heldPlace: string = PLACE_F1_T1,
    ): Promise<[A, B]> {
      const queued = await holding(
        "select 1 from assignments where id = $1 for update",
        [heldPlace],
        async () => {
          if (run % 2 === 0) {
            const a = await queue(0, first);
            const b = await queue(1, second);
            return { a, b };
          }
          const b = await queue(1, second);
          const a = await queue(0, first);
          return { a, b };
        },
      );
      return [valueOf(await queued.a.outcome), valueOf(await queued.b.outcome)];
    }

    it("lets one of a reversal and a reassignment of a swapped duty win (NFR5.4)", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const id = await openSwap();
        assert.equal(
          (await call(0, PARENT_F2, "swap_respond($1, $2, true, 1)", [nextKey("race"), id])).state,
          "success",
        );
        const appliedVersion = await requestVersion(db, id);
        const placeVersion = (await placeRow(db, PLACE_F1_T1)).version;
        const [reversal, reassignment] = await inTurn(
          run,
          () =>
            call(0, SUPER_ADMIN, "swap_reverse($1, $2, $3)", [nextKey("race"), id, appliedVersion]),
          () =>
            call(1, ADMIN_G1, "duty_reassign($1, $2, $3, $4)", [
              nextKey("race"),
              TASK_1,
              placeVersion,
              FAMILY_SIX,
            ]),
        );
        const label = `run ${run}: ${JSON.stringify({ reversal, reassignment })}`;
        const reversed = reversal.state === "success";
        assert.equal(reversed, run % 2 === 0, `${label}: the call ahead wins`);
        assert.notEqual(reversed, reassignment.state === "success", label);
        assert.equal(
          reversed ? reassignment.code : reversal.code,
          reversed ? "VERSION_CONFLICT" : "SWAP_CHANGED_SINCE",
          label,
        );
        assert.equal(
          String((await requestRow(db, id)).status),
          reversed ? "reversed" : "applied",
          label,
        );
        assert.deepEqual(
          [
            (await placeRow(db, PLACE_F1_T1)).family_id,
            (await placeRow(db, PLACE_F2_T3)).family_id,
          ],
          reversed ? [FAMILY_1, FAMILY_2] : [FAMILY_SIX, FAMILY_1],
          label,
        );
        await assertConsistent(label);
      }
    });

    it("ends a swap once when its acceptance meets the daily expiry run", async () => {
      for (let run = 0; run < RUNS; run += 1) {
        await seedSwapWorld(db, schema);
        const id = await openSwap();
        // The run is given a moment after both duties have started (they start 10 and 12 days from now); the acceptance
        // uses the real current time. So either may end the request, as at the start of the earlier duty.
        const later = String(
          (await db.query("select (now() + interval '20 days')::text as t")).rows[0].t,
        );
        const [accept, expiry] = await inTurn(
          run,
          () => call(0, PARENT_F2, "swap_respond($1, $2, true, 1)", [nextKey("race"), id]),
          async () =>
            (
              await pool[1]!.query(
                `select ${schema}.dutychanges_swap_expiry_check($1::timestamptz) as result`,
                [later],
              )
            ).rows[0].result as { created: number; skipped: number },
        );
        const label = `run ${run}: ${JSON.stringify({ accept, expiry })}`;
        const accepted = accept.state === "success";
        assert.equal(accepted, run % 2 === 0, `${label}: the call ahead ends the request`);
        if (!accepted) {
          assert.deepEqual(
            [accept.state, accept.code],
            ["conflict", "SWAP_REQUEST_NOT_OPEN"],
            label,
          );
        }
        assert.equal(
          String((await requestRow(db, id)).status),
          accepted ? "applied" : "expired",
          label,
        );
        assert.deepEqual(
          [await placeRow(db, PLACE_F1_T1), await placeRow(db, PLACE_F2_T3)].map((place) => [
            place.family_id,
            place.status,
          ]),
          accepted
            ? [
                [FAMILY_2, "active"],
                [FAMILY_1, "active"],
              ]
            : [
                [FAMILY_1, "active"],
                [FAMILY_2, "active"],
              ],
          label,
        );
        const notices = async (kind: string) =>
          Number(
            (
              await db.query(
                "select count(*) from notifications where kind = $1 and target_ref::text = $2",
                [kind, id],
              )
            ).rows[0].count,
          );
        const expiredNotices = await notices("swap_expired");
        const decidedNotices = await notices("swap_decided");
        assert.equal(expiry.created, expiredNotices, label);
        assert.equal(accepted ? expiredNotices : decidedNotices, 0, label);
        assert.ok((accepted ? decidedNotices : expiredNotices) > 0, label);
        await assertConsistent(label);
      }
    });

    // NFR5.2: two proposals naming the same place at once give one request and one REQUEST_DUPLICATE. Both callers send
    // the versions their screens showed before either proposal.
    for (const shared of ["source", "target"] as const) {
      it(`gives one request and one REQUEST_DUPLICATE for two proposals with the same ${shared} (NFR5.2)`, async () => {
        const refusals: string[] = [];
        for (let run = 0; run < RUNS; run += 1) {
          await seedSwapWorld(db, schema);
          const pairs: [string, string, string][] =
            shared === "source"
              ? [
                  [PARENT_F1, PLACE_F1_T1, PLACE_F2_T3],
                  [PARENT_F1, PLACE_F1_T1, PLACE_AG1_T2],
                ]
              : [
                  [PARENT_F1, PLACE_F1_T1, PLACE_F2_T3],
                  [ADMIN_G1, PLACE_AG1_T2, PLACE_F2_T3],
                ];
          const sends: ((index: number) => ReturnType<typeof call>)[] = [];
          for (const [account, source, target] of pairs) {
            const sv = (await placeRow(db, source)).version;
            const tv = (await placeRow(db, target)).version;
            sends.push((index) => propose(index, account, source, target, sv, tv));
          }
          const answers = await atOnce(
            run,
            () => sends[0]!(0),
            () => sends[1]!(1),
          );
          const label = `run ${run}: ${JSON.stringify(answers)}`;
          const won = answers.filter((a) => a.state === "success");
          assert.equal(won.length, 1, label);
          assert.deepEqual(
            (await db.query("select id from change_requests where status = 'open'")).rows,
            [{ id: won[0]!.reference }],
            label,
          );
          const lost = answers.find((a) => a.state !== "success")!;
          refusals.push(`${lost.state}/${lost.code}`);
          await assertConsistent(label);
        }
        // Judged after all runs, so every run is checked for the single request and the consistency first.
        assert.deepEqual(refusals, Array(RUNS).fill("conflict/REQUEST_DUPLICATE"));
      });
    }

    /**
     * The first family has picked the Saturday opening for its indoor-cleaning week. The school year of this world is
     * first moved around today, so there are weeks ahead on any day. `weekPlace` is the family's place on that week.
     */
    async function pickedWeekend() {
      await seedSwapWorld(db, schema);
      await db.query(
        "update school_years set starts_on = school_today() - 60, ends_on = school_today() + 300, changeover_date = school_today() + 280 where id = $1",
        [YEAR_1],
      );
      const world = await publishedWeekend(db, schema);
      const saturday = await slotOf(db, world, "saturday_opening");
      const picked = await pickCommand(
        db,
        schema,
        PARENT_F1,
        world.indoor.id,
        "saturday_opening",
        saturday.place_version,
      );
      assert.equal(picked.state, "success", JSON.stringify(picked));
      const weekPlace = (
        await db.query(
          "select t.id as duty_id, a.id as place_id, a.version from tasks t join assignments a on a.task_id = t.id and a.status <> 'removed' where t.origin_kind = 'rota_week' and t.origin_id = $1",
          [world.indoor.id],
        )
      ).rows[0] as { duty_id: string; place_id: string; version: number };
      return { world, weekPlace };
    }

    /** A change of the picking week's pick to the Sunday opening, as the account's screen shows it now. */
    async function sundayChange(world: WeekendWorld, account: string) {
      const sunday = await slotOf(db, world, "sunday_opening");
      return {
        sundayPlace: sunday.place_id,
        change: () =>
          call(1, account, "weekend_pick_set($1, $2, $3, $4)", [
            nextKey("race"),
            world.indoor.id,
            "sunday_opening",
            sunday.place_version,
          ]),
      };
    }

    /**
     * The world of `pickedWeekend`, with the picking week also proposed in a swap for a coordinator family's duty.
     * `accept` is the other family's acceptance, which moves the pick; `change` is the first family's change of the pick
     * to the Sunday opening, as its screen showed it before either call.
     */
    async function pickAndSwap() {
      const { world, weekPlace: week } = await pickedWeekend();
      const made = await propose(
        0,
        PARENT_F1,
        week.place_id,
        PLACE_AG1_T2,
        week.version,
        (await placeRow(db, PLACE_AG1_T2)).version,
      );
      assert.equal(made.state, "success", JSON.stringify(made));
      return {
        world,
        requestId: String(made.reference),
        ...(await sundayChange(world, PARENT_F1)),
        accept: () =>
          call(0, ADMIN_G1, "swap_respond($1, $2, true, 1)", [nextKey("race"), made.reference]),
      };
    }

    type Settled = PromiseSettledResult<Awaited<ReturnType<typeof call>>>;
    const describeResult = (result: Settled) =>
      result.status === "fulfilled"
        ? `${result.value.state}/${result.value.code}`
        : `error ${(result.reason as { code?: string }).code}: ${(result.reason as Error).message}`;
    const succeeded = (result: Settled) =>
      result.status === "fulfilled" && result.value.state === "success";

    /**
     * After both calls: the picks agree with their places, nothing is half done, and the one pick has moved with the week
     * to the family that has the week now, on the Sunday slot if the change counted and on the Saturday slot if it did not.
     */
    async function assertPickMoved(
      world: WeekendWorld,
      changed: boolean,
      label: string,
      weekFamily: string = FAMILY_ADMIN_G1,
    ) {
      assert.deepEqual(await pickInvariantProblems(db), [], label);
      await assertConsistent(label);
      const moved = await slotOf(db, world, changed ? "sunday_opening" : "saturday_opening");
      const free = await slotOf(db, world, changed ? "saturday_opening" : "sunday_opening");
      assert.deepEqual(
        [moved.family_id, moved.source, free.family_id, free.source],
        [weekFamily, "weekend_pick", world.weekend.family, "rota_publish"],
        label,
      );
      assert.equal(await count(db, "weekend_picks"), 1, label);
    }

    it("keeps one consistent weekend pick when an acceptance meets the family's change of it (NFR5.5)", async () => {
      const outcomes: Record<string, number> = {};
      const failed: string[] = [];
      for (let run = 0; run < RUNS; run += 1) {
        const race = await pickAndSwap();
        // Both are always awaited, so a failure of one (a deadlock, say) leaves no call running into the next run.
        const settle = (work: () => ReturnType<typeof call>) => async () =>
          (await Promise.allSettled([work()]))[0]!;
        const [accept, change] = await atOnce(run, settle(race.accept), settle(race.change));
        const outcome = `acceptance ${describeResult(accept)}, change ${describeResult(change)}`;
        outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
        const label = `run ${run}: ${outcome}`;
        // The acceptance must apply; the change must be applied or refused, never fail with a database error.
        if (!succeeded(accept) || change.status === "rejected") failed.push(label);
        assert.deepEqual(await pickInvariantProblems(db), [], label);
        await assertConsistent(label);
        if (succeeded(accept)) await assertPickMoved(race.world, succeeded(change), label);
      }
      report(`acceptance against pick change in ${schema}: ${JSON.stringify(outcomes)}`);
      // Judged after all runs, so every run is checked for a consistent pick first.
      assert.deepEqual(failed, []);
    });

    // The three ways the two calls of NFR5.5 can overlap, each forced with a row held by a third connection, so that
    // they do not depend on chance.
    it("moves the changed pick when the family's change is ahead of the acceptance (NFR5.5)", async () => {
      const race = await pickAndSwap();
      const queued = await holding(
        "select 1 from assignments where id = $1 for update",
        [race.sundayPlace],
        async () => {
          const change = await queue(1, race.change);
          const accept = await queue(0, race.accept);
          return { change, accept };
        },
      );
      const accept = await queued.accept.outcome;
      const change = await queued.change.outcome;
      const label = `acceptance ${describeResult(accept)}, change ${describeResult(change)}`;
      assert.deepEqual([succeeded(accept), succeeded(change)], [true, true], label);
      await assertPickMoved(race.world, true, label);
    });

    it("ends without a database error when the change arrives while the acceptance holds its places (NFR5.5)", async () => {
      const race = await pickAndSwap();
      // The acceptance locks its duties and places first and the request row after them, where it is stopped here.
      const queued = await holding(
        "select 1 from change_requests where id = $1 for update",
        [race.requestId],
        async () => {
          const accept = await queue(0, race.accept);
          const change = await queue(1, race.change);
          return { accept, change };
        },
      );
      const accept = await queued.accept.outcome;
      const change = await queued.change.outcome;
      const label = `acceptance ${describeResult(accept)}, change ${describeResult(change)}`;
      assert.deepEqual([accept.status, change.status], ["fulfilled", "fulfilled"], label);
      assert.ok(succeeded(accept), label);
      await assertPickMoved(race.world, succeeded(change), label);
    });

    it("refuses a change that is under way when the acceptance moves the week to another family (NFR5.5)", async () => {
      const race = await pickAndSwap();
      // The change has checked that the week is its family's and is stopped at the family locks that follow. The row
      // held is one of a family the acceptance does not touch, in a mode that does not stop its foreign key checks.
      const queued = await holding(
        "select 1 from families where id = $1 for no key update",
        [FAMILY_SIX],
        async () => {
          const change = await queue(1, race.change);
          const [accept] = await Promise.allSettled([race.accept()]);
          return { change, accept: accept! };
        },
      );
      const change = await queued.change.outcome;
      const label = `acceptance ${describeResult(queued.accept)}, change ${describeResult(change)}`;
      assert.ok(succeeded(queued.accept), label);
      assert.equal(change.status, "fulfilled", label);
      assert.equal(
        succeeded(change),
        false,
        `${label}: the week is no longer the caller's family's`,
      );
      assert.equal(describeResult(change), "denied/authorization_denied", label);
      await assertPickMoved(race.world, false, label);
    });

    type PickRace = {
      world: WeekendWorld;
      sundayPlace: string;
      change: () => ReturnType<typeof call>;
      /** The administrator's call that takes the picking week from the family that is changing its pick. */
      admin: () => ReturnType<typeof call>;
    };

    /**
     * A pick change and an administrator's call that moves the week, 20 times, both in flight at once and queued on the
     * Sunday place, which both lock. In even runs the change is ahead and counts before the week moves; in odd runs the
     * administrator's call is ahead, so the change has passed its first ownership test before the week moves and must
     * be denied once it holds its locks.
     */
    async function pickChangeAgainst(
      prepare: () => Promise<PickRace>,
      check: (world: WeekendWorld, changed: boolean, label: string) => Promise<void>,
    ) {
      for (let run = 0; run < RUNS; run += 1) {
        const race = await prepare();
        // The administrator's call runs on the first connection, so it is inTurn's first call: odd turns put it ahead.
        const [admin, change] = await inTurn(run + 1, race.admin, race.change, race.sundayPlace);
        const label = `run ${run}: ${JSON.stringify({ change, admin })}`;
        assert.equal(admin.state, "success", label);
        assert.deepEqual(
          [change.state, change.code],
          run % 2 === 0 ? ["success", null] : ["denied", "authorization_denied"],
          label,
        );
        assert.deepEqual(await pickInvariantProblems(db), [], label);
        await assertConsistent(label);
        await check(race.world, change.state === "success", label);
      }
    }

    it("keeps one consistent weekend pick when a reassignment of the week meets a change of its pick (NFR5.5)", async () => {
      await pickChangeAgainst(
        async () => {
          const { world, weekPlace } = await pickedWeekend();
          return {
            world,
            ...(await sundayChange(world, PARENT_F1)),
            admin: () =>
              call(0, SUPER_ADMIN, "duty_reassign($1, $2, $3, $4)", [
                nextKey("race"),
                weekPlace.duty_id,
                weekPlace.version,
                FAMILY_SIX,
              ]),
          };
        },
        (world, changed, label) => assertPickMoved(world, changed, label, FAMILY_SIX),
      );
    });

    it("keeps one consistent weekend pick when a reversal meets the new family's change of it (NFR5.5)", async () => {
      await pickChangeAgainst(
        async () => {
          const swap = await pickAndSwap();
          const accepted = await swap.accept();
          assert.equal(accepted.state, "success", JSON.stringify(accepted));
          const appliedVersion = await requestVersion(db, swap.requestId);
          return {
            world: swap.world,
            ...(await sundayChange(swap.world, ADMIN_G1)),
            admin: () =>
              call(0, SUPER_ADMIN, "swap_reverse($1, $2, $3)", [
                nextKey("race"),
                swap.requestId,
                appliedVersion,
              ]),
          };
        },
        // The reversal gives the week, and with it the pick, back to the first family.
        (world, changed, label) => assertPickMoved(world, changed, label, FAMILY_1),
      );
    });

    it("keeps no weekend pick when an approved cancellation of the week meets a change of its pick (NFR5.5)", async () => {
      await pickChangeAgainst(
        async () => {
          const { world, weekPlace } = await pickedWeekend();
          const made = await call(0, PARENT_F1, "cancellation_request($1, $2, $3, 'Beteg')", [
            nextKey("race"),
            weekPlace.place_id,
            weekPlace.version,
          ]);
          assert.equal(made.state, "success", JSON.stringify(made));
          return {
            world,
            ...(await sundayChange(world, PARENT_F1)),
            admin: () =>
              call(0, SUPER_ADMIN, "cancellation_decide($1, $2, true, 1)", [
                nextKey("race"),
                made.reference,
              ]),
          };
        },
        // The week has no family any more, so both slots are back with the weekend family and no pick is left.
        async (world, _changed, label) => {
          assert.equal(await count(db, "weekend_picks"), 0, label);
          for (const name of ["saturday_opening", "sunday_opening"]) {
            const slot = await slotOf(db, world, name);
            assert.deepEqual(
              [slot.family_id, slot.source],
              [world.weekend.family, "rota_publish"],
              label,
            );
          }
        },
      );
    });
  });
}
