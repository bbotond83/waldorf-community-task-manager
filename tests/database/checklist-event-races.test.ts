import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import { DIRECTORY_SCHEMAS, nextKey, openDirectoryDatabase } from "./directory-support.ts";
import {
  caller,
  checklistOf,
  GROUP_EVENT,
  idsOf,
  rowsOf,
  seedEventWorld,
  seedSampleChecklist,
} from "./checklist-support.ts";
import { noticeRows } from "./events-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";
import { forcedOverlap, type HeldCall, type NamedLock } from "./two-at-once-support.ts";
import {
  ADMIN_G1,
  GROUP_1,
  PARENT_F1,
  PARENT_F2,
  PARENT_ROW_ADMIN_G1,
  PARENT_ROW_F1,
  PARENT_ROW_F2,
} from "./working-groups-support.ts";

/**
 * Two people at once on a checklist and on the event it belongs to (U5, FR12.1 to FR12.3, BR1.1 to BR3.2), each case
 * forced into both orders. Every call of the unit takes the event row first, so the call that is ahead holds the event
 * row (and the task row after it) in an open transaction, the other call is sent and seen waiting on it, and then the
 * first one commits. Nothing is left to timing; the 10-run free-for-all races are in checklist-claims-races.test.ts.
 *
 * The fixed list of must-have tests (allowed, refused, out of reach, outdated screen, repeated click, two at once) is
 * covered for these commands by checklist-claims.test.ts (the first five) and by this file (two at once). Every case
 * below is therefore a "two at once" case; none of the other five slots is repeated here.
 */
type Order = "ahead" | "behind";

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`checklist and event two at once in ${schema}`, () => {
    let db: pg.Client;
    let holder: pg.Client;
    let waiter: pg.Client;
    let observer: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
      [holder, waiter, observer] = await Promise.all([
        openDatabase(),
        openDatabase(),
        openDatabase(),
      ]);
      await useSchema(waiter, schema);
    });
    after(async () => {
      await Promise.all([holder.end(), waiter.end(), observer.end()]);
      await db.end();
    });
    beforeEach(async () => {
      await seedEventWorld(db, schema);
      await db.query("delete from checklist_templates");
      await seedSampleChecklist(
        caller(() => db, schema),
        ADMIN_G1,
        GROUP_EVENT,
        true,
        db,
      );
    });

    const viaDb = caller(() => db, schema);
    const viaWaiter = caller(() => waiter, schema);
    const ownTask = async (title: string) => (await idsOf(db, GROUP_EVENT)).task(title);
    const taskRow = async (task: string) =>
      (await rowsOf(db, "event_checklist_tasks", "id = $1", [task]))[0];
    const headVersion = async () =>
      (await checklistOf(viaDb, ADMIN_G1, GROUP_EVENT)).item.checklist_version;
    const claimRows = (task: string) => rowsOf(db, "checklist_claims", "task_id = $1", [task]);
    const answer = (result: { state: string; code: string | null }) =>
      `${result.state}/${result.code}`;

    const claimCall = (account: string, task: string): HeldCall => ({
      account,
      sql: "checklist_claim($1, $2, null, null)",
      values: [nextKey("claim"), task],
    });
    const markCall = (account: string, task: string, version: number): HeldCall => ({
      account,
      sql: "checklist_task_mark_done($1, $2, $3)",
      values: [nextKey("done"), task, version],
    });
    const removeCall = (task: string, version: number): HeldCall => ({
      account: ADMIN_G1,
      sql: "checklist_task_remove($1, $2, $3)",
      values: [nextKey("rm"), task, version],
    });
    const cancelCall = async (): Promise<HeldCall> => {
      const stored = (await rowsOf(db, "events", "id = $1", [GROUP_EVENT]))[0]!;
      const body = {
        id: GROUP_EVENT,
        group_id: GROUP_1,
        expected_version: stored.version,
        title: stored.title,
        starts_at: (stored.starts_at as Date).toISOString(),
        ends_at: (stored.ends_at as Date).toISOString(),
        status: "cancelled",
      };
      return {
        account: ADMIN_G1,
        sql: "event_save($1, $2::jsonb)",
        values: [nextKey("cancel"), JSON.stringify(body)],
      };
    };
    const sent = (call: HeldCall) => viaWaiter(call.account, call.sql, [...call.values]);
    /** The event row, which every call of these cases takes first, and optionally the task row it takes next. */
    const eventRow = (): NamedLock => ({
      what: "the event row",
      sql: "select 1 from events where id = $1 for update nowait",
      values: [GROUP_EVENT],
    });
    const taskLock = (task: string): NamedLock => ({
      what: "the task row",
      sql: "select 1 from event_checklist_tasks where id = $1 for update nowait",
      values: [task],
    });
    const overlap = (label: string, hold: HeldCall, other: HeldCall, task?: string) =>
      forcedOverlap({
        label,
        schema,
        observer,
        holder,
        waiter,
        hold,
        named: task ? [eventRow(), taskLock(task)] : [eventRow()],
        send: () => sent(other),
      });

    /** Registers a case once for each order of its two calls. */
    const bothOrders = (
      rule: string,
      title: string,
      names: Record<Order, string>,
      run: (order: Order, label: string) => Promise<void>,
    ) => {
      for (const order of ["ahead", "behind"] as const) {
        it(`two at once: ${rule} ${title} (${names[order]})`, () =>
          run(order, `${rule} ${title}, ${names[order]}`));
      }
    };

    const twoMarks = ["first helper ahead", "second helper ahead"] as const;
    bothOrders(
      "BR1.1",
      "two helpers mark one task done: one done mark, the other is told TASK_DONE",
      { ahead: twoMarks[0], behind: twoMarks[1] },
      async (order, label) => {
        const task = await ownTask("Székek bevitele");
        for (const account of [PARENT_F1, PARENT_F2]) {
          const taken = await viaDb(account, "checklist_claim($1, $2, null, null)", [
            nextKey("claim"),
            task,
          ]);
          assert.equal(taken.state, "success", `${label}: set-up claim ${answer(taken)}`);
        }
        const version = Number((await taskRow(task))!.version);
        const [ahead, behind, aheadRow] =
          order === "ahead"
            ? [PARENT_F1, PARENT_F2, PARENT_ROW_F1]
            : [PARENT_F2, PARENT_F1, PARENT_ROW_F2];
        const { held, waited } = await overlap(
          label,
          markCall(ahead, task, version),
          markCall(behind, task, version),
          task,
        );
        assert.equal(held.state, "success", `${label}: the first mark ${answer(held)}`);
        assert.equal(answer(waited), "conflict/TASK_DONE", `${label}: the second mark`);
        const done = (await taskRow(task))!;
        assert.notEqual(done.done_at, null, `${label}: the task is done`);
        assert.equal(done.done_by_parent_id, aheadRow, `${label}: the first helper is recorded`);
        assert.equal((await claimRows(task)).length, 2, `${label}: both claims stay`);
      },
    );

    bothOrders(
      "BR1.1",
      "the team and a helper mark one task done: the first counts, the other is told TASK_DONE",
      { ahead: "team member ahead", behind: "helper ahead" },
      async (order, label) => {
        const task = await ownTask("Székek bevitele");
        const taken = await viaDb(PARENT_F1, "checklist_claim($1, $2, null, null)", [
          nextKey("claim"),
          task,
        ]);
        assert.equal(taken.state, "success", `${label}: set-up claim ${answer(taken)}`);
        const version = Number((await taskRow(task))!.version);
        const [ahead, behind, aheadRow] =
          order === "ahead"
            ? [ADMIN_G1, PARENT_F1, PARENT_ROW_ADMIN_G1]
            : [PARENT_F1, ADMIN_G1, PARENT_ROW_F1];
        const { held, waited } = await overlap(
          label,
          markCall(ahead, task, version),
          markCall(behind, task, version),
          task,
        );
        assert.equal(held.state, "success", `${label}: the first mark ${answer(held)}`);
        assert.equal(answer(waited), "conflict/TASK_DONE", `${label}: the second mark`);
        assert.equal((await taskRow(task))!.done_by_parent_id, aheadRow, `${label}: who did it`);
      },
    );

    bothOrders(
      "BR2.1 BR2.2",
      "a task deleted and claimed: delete first leaves no claim, claim first keeps the task",
      { ahead: "delete ahead of the claim", behind: "claim ahead of the delete" },
      async (order, label) => {
        const task = await ownTask("Nyári virágok");
        const remove = removeCall(task, await headVersion());
        const claim = claimCall(PARENT_F1, task);
        if (order === "ahead") {
          const { held, waited } = await overlap(label, remove, claim, task);
          assert.equal(held.state, "success", `${label}: the delete ${answer(held)}`);
          assert.equal(answer(waited), "denied/CHECKLIST_TASK_UNAVAILABLE", `${label}: the claim`);
          assert.equal(await taskRow(task), undefined, `${label}: the task is gone`);
          assert.equal((await claimRows(task)).length, 0, `${label}: no claim exists`);
        } else {
          const { held, waited } = await overlap(label, claim, remove, task);
          assert.equal(held.state, "success", `${label}: the claim ${answer(held)}`);
          assert.equal(answer(waited), "conflict/TASK_HAS_CLAIMS", `${label}: the delete`);
          assert.notEqual(await taskRow(task), undefined, `${label}: the task stays`);
          assert.equal((await claimRows(task)).length, 1, `${label}: the claim stays`);
        }
      },
    );

    bothOrders(
      "BR3.1 BR3.2",
      "an event cancelled and a task claimed: cancel first refuses the claim, claim first stays and the claimant is told",
      { ahead: "cancellation ahead of the claim", behind: "claim ahead of the cancellation" },
      async (order, label) => {
        const task = await ownTask("Székek bevitele");
        const cancel = await cancelCall();
        const claim = claimCall(PARENT_F1, task);
        const told = async (parent: string) =>
          (await noticeRows(db, parent, "event_cancelled")).length;
        if (order === "ahead") {
          const { held, waited } = await overlap(label, cancel, claim);
          assert.equal(held.state, "success", `${label}: the cancellation ${answer(held)}`);
          assert.equal(answer(waited), "conflict/EVENT_CLOSED", `${label}: the claim`);
          assert.equal((await claimRows(task)).length, 0, `${label}: no claim exists`);
          assert.equal(
            await told(PARENT_ROW_F1),
            0,
            `${label}: no claim, so the parent is not told`,
          );
        } else {
          const { held, waited } = await overlap(label, claim, cancel);
          assert.equal(held.state, "success", `${label}: the claim ${answer(held)}`);
          assert.equal(waited.state, "success", `${label}: the cancellation ${answer(waited)}`);
          assert.equal((await claimRows(task)).length, 1, `${label}: the claim stays`);
          assert.equal(await told(PARENT_ROW_F1), 1, `${label}: the claimant is among those told`);
          assert.equal(
            await told(PARENT_ROW_F2),
            0,
            `${label}: a parent with no claim is not told`,
          );
        }
        const status = (await rowsOf(db, "events", "id = $1", [GROUP_EVENT]))[0]!.status;
        assert.equal(status, "cancelled", `${label}: the event is cancelled`);
      },
    );
  });
}
