import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  openDirectoryDatabase,
  ORGANIZATION,
  PARENT_ROW_CO,
  SUPER_ADMIN,
  uuid,
} from "./directory-support.ts";
import { COMMUNITY_EVENT, insertEvent } from "./events-support.ts";
import { insertBook } from "./library-support.ts";
import { holdRows, key, openRequestsFixture, start, valueOf } from "./removal-lock-support.ts";
import { BOOK_OWNED, familyVersion, type Result, seedRemovalWorld } from "./removal-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";
import { seedSwapWorld, requestRow } from "./swaps-support.ts";

const LATE_EVENT = (n: number) => uuid(9930 + n);
const LATE_BOOK = uuid(9940);

/**
 * Complete clean-up sets (U1; FR1.6, FR2.2, BR3.1, BR4.5). A removal step that chooses its rows by reading and then
 * locks them must see a row written by someone else while it waited: it chooses, locks and chooses again until the
 * rows it locked are the rows there are, at most five times. Each overlap is forced: a holder keeps one row so the step
 * stops after it has chosen, a record is written meanwhile, and only then the holder lets go.
 *
 * Expected results, stated before the run:
 *  - a record written while the step waited is cleaned up by the same removal;
 *  - a set that changes after each of five lock rounds ends the removal with VERSION_CONFLICT and nothing is changed;
 *  - the daily swap expiry run ends a request that became due while it waited;
 *  - the same key sent again after a removal answers as a replay and does not remove anything twice.
 */
for (const schema of DIRECTORY_SCHEMAS) {
  describe(`removal clean-up sets in ${schema}`, () => {
    const attachSchema = useSchema;
    let db: pg.Client;
    let runner: pg.Client;
    let holders: pg.Client[];

    before(async () => {
      db = await openDirectoryDatabase(schema);
      runner = await openDatabase();
      await attachSchema(runner, schema);
      holders = [];
      for (let n = 0; n < 6; n += 1) {
        const holder = await openDatabase();
        await attachSchema(holder, schema);
        holders.push(holder);
      }
    });
    after(async () => {
      for (const holder of holders) await holder.query("rollback").catch(() => undefined);
      await Promise.all([db.end(), runner.end(), ...holders.map((holder) => holder.end())]);
    });
    beforeEach(async () => {
      for (const holder of holders) await holder.query("rollback").catch(() => undefined);
    });

    /** Waits until the runner waits for a lock that this holder holds (not for an earlier one). */
    async function blockedBy(holder: pg.Client): Promise<void> {
      const runnerPid = (runner as unknown as { processID: number }).processID;
      const holderPid = (holder as unknown as { processID: number }).processID;
      for (let attempt = 0; attempt < 1000; attempt += 1) {
        const result = await db.query(
          "select $2::int = any (pg_blocking_pids($1::int)) as blocked",
          [runnerPid, holderPid],
        );
        if (result.rows[0].blocked) return;
        await sleep(5);
      }
      assert.fail("the removal never waited for the held row");
    }

    const holdEvent = (holder: pg.Client, event: string) =>
      holdRows(holder, "select 1 from events where id = $1 for no key update", [event]);

    const removal = async (idempotencyKey: string = key("rm")) => {
      const version = await familyVersion(db, FAMILY_1);
      return () =>
        callFunction(runner, schema, SUPER_ADMIN, "family_archive($1, $2, $3)", [
          idempotencyKey,
          FAMILY_1,
          version,
        ]);
    };

    async function signUp(event: string, parent: string = PARENT_ROW_CO) {
      await db.query(
        `insert into event_signups (organization_id, event_id, parent_id, family_id, note)
         values ($1, $2, $3, $4, 'késői jelentkezés')`,
        [ORGANIZATION, event, parent, FAMILY_1],
      );
    }

    const signupsNaming = async () =>
      Number(
        (
          await db.query(
            "select count(*)::int as n from event_signups where family_id = $1 or parent_id in (select id from parents where family_id = $1)",
            [FAMILY_1],
          )
        ).rows[0].n,
      );

    describe("events step", () => {
      beforeEach(async () => {
        await seedRemovalWorld(db, schema);
      });

      it("a sign-up written while the step waited for its first event is cleaned up by the same removal", async () => {
        await insertEvent(db, { id: LATE_EVENT(1), title: "Késői ünnep" });
        const held = await holdEvent(holders[0]!, COMMUNITY_EVENT);
        const started = await start(db, runner, await removal());
        await signUp(LATE_EVENT(1));
        await held.release();
        const answer = valueOf(await started.outcome) as Result;
        assert.equal(answer.state, "success", JSON.stringify(answer));
        assert.equal(
          await signupsNaming(),
          0,
          "no sign-up still names the removed family or its parents",
        );
      });

      it("a set that changes after each of five lock rounds ends the removal with VERSION_CONFLICT and changes nothing", async () => {
        for (let n = 1; n <= 5; n += 1)
          await insertEvent(db, { id: LATE_EVENT(n), title: `Késői ${n}` });
        const held = [await holdEvent(holders[0]!, COMMUNITY_EVENT)];
        for (let n = 1; n <= 4; n += 1) held.push(await holdEvent(holders[n]!, LATE_EVENT(n)));
        const started = await start(db, runner, await removal());
        for (let round = 0; round <= 4; round += 1) {
          await blockedBy(holders[round]!);
          await signUp(LATE_EVENT(round + 1));
          const status = (await db.query("select status from families where id = $1", [FAMILY_1]))
            .rows[0].status;
          assert.equal(status, "active", "the family is untouched while the removal waits");
          await held[round]!.release();
        }
        const answer = valueOf(await started.outcome) as Result;
        assert.deepEqual([answer.state, answer.code], ["conflict", "VERSION_CONFLICT"]);
        const family = (await db.query("select status from families where id = $1", [FAMILY_1]))
          .rows[0];
        assert.equal(family.status, "active", "nothing of the removal remains");
        assert.equal(
          await signupsNaming(),
          6,
          "the original sign-up and the five late ones are untouched",
        );
        // The same removal sent again once things are quiet succeeds: the refusal was not stored.
        const retry = (await (await removal())()) as Result;
        assert.equal(retry.state, "success", JSON.stringify(retry));
        assert.equal(await signupsNaming(), 0);
      });
    });

    describe("library step", () => {
      beforeEach(async () => {
        await seedRemovalWorld(db, schema);
      });

      it("a book written for the family's parent while the step waited for a held book is cleaned up", async () => {
        const held = await holdRows(
          holders[0]!,
          "select 1 from books where id = $1 for no key update",
          [BOOK_OWNED],
        );
        const started = await start(db, runner, await removal());
        await insertBook(db, { id: LATE_BOOK, owner: PARENT_ROW_CO, title: "Késői könyv" });
        await held.release();
        const answer = valueOf(await started.outcome) as Result;
        assert.equal(answer.state, "success", JSON.stringify(answer));
        const owners = await db.query("select owner_parent_id from books where id in ($1, $2)", [
          LATE_BOOK,
          BOOK_OWNED,
        ]);
        assert.deepEqual(
          owners.rows.map((row) => row.owner_parent_id),
          [null, null],
        );
      });
    });

    describe("swap expiry run", () => {
      const FIRST_LATE_TASK = uuid(7020);
      const SECOND_LATE_TASK = uuid(7021);
      beforeEach(async () => {
        await seedSwapWorld(db, schema);
        await openRequestsFixture(db, 4);
        // Request number 2 (a swap, tasks 7020 and 7021) is not due yet; it becomes due while the run waits.
        await db.query(
          "update tasks set starts_at = now() + interval '40 days', ends_at = now() + interval '40 days 2 hours' where id in ($1, $2)",
          [FIRST_LATE_TASK, SECOND_LATE_TASK],
        );
      });

      it("a request that became due while the run waited for a held place is ended by the same run", async () => {
        const held = await holdRows(
          holders[0]!,
          "select 1 from assignments where id = $1 for no key update",
          [uuid(7002)],
        );
        const later = String(
          (await db.query("select (now() + interval '12 days')::text as t")).rows[0].t,
        );
        const started = await start(db, runner, () =>
          runner.query("select dutychanges_swap_expiry_check($1::timestamptz) as result", [later]),
        );
        await db.query(
          "update tasks set starts_at = now() + interval '1 day', ends_at = now() + interval '1 day 2 hours' where id in ($1, $2)",
          [FIRST_LATE_TASK, SECOND_LATE_TASK],
        );
        await held.release();
        const answer = valueOf(await started.outcome);
        assert.ok(answer.rows[0].result.created >= 0);
        const open = await db.query(
          "select count(*)::int as n from change_requests where status = 'open' and id in ($1, $2, $3, $4)",
          [uuid(7004), uuid(7014), uuid(7024), uuid(7034)],
        );
        assert.equal(
          open.rows[0].n,
          0,
          "every request that was due, including the late one, ended",
        );
        assert.equal(String((await requestRow(db, uuid(7024))).status), "expired");
      });
    });

    describe("removal replay", () => {
      beforeEach(async () => {
        await seedRemovalWorld(db, schema);
      });

      it("the same key sent again after a removal answers as a replay and removes nothing twice", async () => {
        const send = await removal("replay-key");
        const done = (await send()) as Result;
        assert.equal(done.state, "success", JSON.stringify(done));
        const audits = async () =>
          Number(
            (
              await db.query(
                "select count(*)::int as n from audit_events where action = 'lifecycle.family_removed'",
              )
            ).rows[0].n,
          );
        assert.equal(await audits(), 1);
        const again = (await send()) as Result;
        assert.equal(again.state, "success");
        assert.equal(again.code, "replayed", JSON.stringify(again));
        assert.equal(await audits(), 1, "no second removal and no second audit row");
      });
    });
  });
}
