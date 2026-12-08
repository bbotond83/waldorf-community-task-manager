import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  EVENT_2,
  FAMILY_1,
  FAMILY_2,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  OTHER_ADMIN,
  PARENT_F1,
  PARENT_F2,
  SUPER_ADMIN,
  TASK_2,
  TASK_3,
  TASK_OTHER,
  TEACHER_G1,
  uuid,
} from "./directory-support.ts";
import { count } from "./identity-support.ts";
import { callAndHold, type Result, waitUntilBlocked } from "./removal-support.ts";
import { seedRotaWorld, setChangeover, setStanding } from "./rota-full-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";

type Duty = { id: string; state: string; signup_block: string | null; version: number };

/** An invented rota week and its duty, nobody's place yet: the rota-managed case. */
const QA_ROTA_PLAN = uuid(98501);
const QA_ROTA_WEEK = uuid(98502);
const QA_ROTA_DUTY = uuid(98503);

/**
 * QA-36-01 (FR1.1 to FR1.4): the duty a parent reads says whether a sign-up would succeed and, when it would not,
 * why, in the fixed order: event cancelled, started, closed, rota-managed, not eligible. The sign-up command keeps
 * every refusal it had. The fixed list of must-have tests, by test name prefix: allowed, refused, out of reach,
 * outdated screen, repeated click, two at once. Every time is set by the test itself (relative to the database's
 * now); nothing depends on today's date. Every name is invented.
 */
for (const schema of DIRECTORY_SCHEMAS) {
  describe(`QA-36-01 sign-up state in ${schema}`, () => {
    let db: pg.Client;

    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
      await db.end();
    });
    beforeEach(async () => {
      await seedRotaWorld(db, schema);
      // The changeover is five days from now; task 2 starts eleven days from now, after it.
      const changeover = (await db.query("select to_char(current_date + 5, 'YYYY-MM-DD') as d"))
        .rows[0].d as string;
      await setChangeover(db, changeover);
    });

    const call = (account: string, sql: string, values: unknown[] = [], client = db) =>
      callFunction(client, schema, account, sql, values);
    const get = (account: string, task: string) => call(account, "duty_get($1)", [task]);
    const duty = async (account: string, task: string) => {
      const result = await get(account, task);
      assert.equal(result.state, "success", JSON.stringify(result));
      return result.item as Duty;
    };
    const listed = async (account: string, task: string) =>
      ((await call(account, "duty_list()")).items as Duty[]).find((item) => item.id === task);
    const taskVersion = async (task: string) =>
      (await db.query("select version from tasks where id = $1", [task])).rows[0].version as number;
    const signUp = async (
      account: string,
      task: string,
      options: { key?: string; version?: number; client?: pg.Client } = {},
    ) =>
      call(
        account,
        "duty_sign_up($1, $2, $3)",
        [options.key ?? nextKey("qa36-su"), task, options.version ?? (await taskVersion(task))],
        options.client ?? db,
      );
    const places = (task: string) =>
      count(db, "assignments", `task_id = '${task}' and status <> 'removed'`);
    const startedOneMinuteAgo = (task: string) =>
      db.query(
        "update tasks set starts_at = now() - interval '1 minute', ends_at = now() + interval '1 hour' where id = $1",
        [task],
      );
    const stateAndBlock = (item: Duty | undefined) => [item?.state, item?.signup_block];

    it("allowed: a free, open, future duty is available with no reason, and the eligible parent signs up (FR1.1)", async () => {
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_2)), ["available", null]);
      assert.deepEqual(stateAndBlock(await listed(PARENT_F1, TASK_2)), ["available", null]);
      const result = await signUp(PARENT_F1, TASK_2);
      assert.equal(result.state, "success", JSON.stringify(result));
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_2)), ["assigned", null]);
    });

    it("refused: a started duty reads closed with the reason started, in the detail and the list, and the sign-up is refused with DUTY_CLOSED (FR1.2, FR1.3)", async () => {
      await startedOneMinuteAgo(TASK_2);
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_2)), ["closed", "started"]);
      assert.deepEqual(stateAndBlock(await listed(PARENT_F1, TASK_2)), ["closed", "started"]);
      const result = await signUp(PARENT_F1, TASK_2);
      assert.deepEqual([result.state, result.code], ["conflict", "DUTY_CLOSED"]);
      assert.equal(await places(TASK_2), 0);
    });

    it("refused: a future duty an administrator closed reads closed with the reason closed, and the sign-up is refused (FR1.2, FR1.3)", async () => {
      await db.query("update tasks set status = 'closed' where id = $1", [TASK_2]);
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_2)), ["closed", "closed"]);
      const result = await signUp(PARENT_F1, TASK_2);
      assert.deepEqual([result.state, result.code], ["conflict", "DUTY_CLOSED"]);
      assert.equal(await places(TASK_2), 0);
    });

    it("refused: a duty of a cancelled event names the cancelled event, not the closure the cancellation caused, even once it has started (FR1.2)", async () => {
      await db.query("update events set status = 'cancelled' where id = $1", [EVENT_2]);
      await db.query("update tasks set status = 'closed' where event_id = $1", [EVENT_2]);
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_3)), ["closed", "event_cancelled"]);
      await startedOneMinuteAgo(TASK_3);
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_3)), ["closed", "event_cancelled"]);
      const result = await signUp(PARENT_F1, TASK_3);
      assert.deepEqual([result.state, result.code], ["conflict", "DUTY_CLOSED"]);
    });

    it("refused: when a duty has started and is closed, the earlier reason of the order wins (started) (FR1.2)", async () => {
      await db.query("update tasks set status = 'closed' where id = $1", [TASK_2]);
      await startedOneMinuteAgo(TASK_2);
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_2)), ["closed", "started"]);
    });

    it("refused: a rota duty reads rota_managed in the view; the parent's detail does not show it and the sign-up is refused with DUTY_ROTA_MANAGED (FR1.2, FR1.3)", async () => {
      const year = (
        await db.query("select id from school_years where organization_id = $1 limit 1", [
          ORGANIZATION,
        ])
      ).rows[0].id as string;
      await db.query(
        `insert into rota_plans (id, organization_id, school_year_id, status, published_at, published_by)
         values ($1, $2, $3, 'published', now(), $4)`,
        [QA_ROTA_PLAN, ORGANIZATION, year, SUPER_ADMIN],
      );
      await db.query(
        `insert into rota_weeks (id, organization_id, plan_id, job, week_start, family_id)
         values ($1, $2, $3, 'indoor_cleaning', date_trunc('week', now() + interval '21 days')::date, $4)`,
        [QA_ROTA_WEEK, ORGANIZATION, QA_ROTA_PLAN, FAMILY_1],
      );
      await db.query(
        `insert into tasks (id, organization_id, title, capacity, starts_at, ends_at, location, origin_kind, origin_id)
         values ($1, $2, 'Kitalált belső takarítás', 1, now() + interval '21 days', now() + interval '21 days 2 hours',
                 'Terem', 'rota_week', $3)`,
        [QA_ROTA_DUTY, ORGANIZATION, QA_ROTA_WEEK],
      );
      const view = (
        await db.query("select coordination_duty_view($1, $2) as v", [QA_ROTA_DUTY, FAMILY_2])
      ).rows[0].v as Duty;
      assert.deepEqual(stateAndBlock(view), ["closed", "rota_managed"]);
      assert.equal(
        (await get(PARENT_F2, QA_ROTA_DUTY)).code,
        "duty_not_found",
        "rota duties stay off the parent's list",
      );
      const result = await signUp(PARENT_F2, QA_ROTA_DUTY);
      assert.deepEqual([result.state, result.code], ["conflict", "DUTY_ROTA_MANAGED"]);
      assert.equal(await places(QA_ROTA_DUTY), 0);
    });

    it("refused: a family leaving before the duty reads ineligible with its reason, and the sign-up is refused with DUTY_INELIGIBLE (FR1.2, FR1.3)", async () => {
      await setStanding(db, schema, FAMILY_1, "leaving");
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_2)), ["ineligible", "ineligible"]);
      const result = await signUp(PARENT_F1, TASK_2);
      assert.equal(result.code, "DUTY_INELIGIBLE");
      assert.equal(await places(TASK_2), 0);
      // A family that stays is not affected by another family's standing.
      assert.deepEqual(stateAndBlock(await duty(PARENT_F2, TASK_2)), ["available", null]);
    });

    it("refused: a full duty keeps its full state and gives no reason, even after it started (FR1.4)", async () => {
      assert.equal((await signUp(PARENT_F2, TASK_2)).state, "success");
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_2)), ["full", null]);
      await startedOneMinuteAgo(TASK_2);
      assert.deepEqual(stateAndBlock(await duty(PARENT_F1, TASK_2)), ["full", null]);
      assert.deepEqual(
        stateAndBlock(await duty(PARENT_F2, TASK_2)),
        ["assigned", null],
        "the own place keeps its state",
      );
    });

    it("out of reach: a teacher and another community's administrator have no duty detail; another community's duty answers like a missing one (FR1.4)", async () => {
      await startedOneMinuteAgo(TASK_2);
      for (const account of [TEACHER_G1, OTHER_ADMIN]) {
        const result = await get(account, TASK_2);
        assert.notEqual(result.state, "success", account);
        assert.equal(result.item, undefined, account);
      }
      assert.equal((await get(PARENT_F1, TASK_OTHER)).code, "duty_not_found");
    });

    it("outdated screen: a page read while the duty was open, sent after an administrator closed it, is refused and adds no place (FR1.3)", async () => {
      const before = await duty(PARENT_F1, TASK_2);
      assert.equal(before.state, "available");
      await db.query("update tasks set status = 'closed' where id = $1", [TASK_2]);
      // Closing raises the duty's version, so the page's version is stale; the closure itself is refused too.
      const stale = await signUp(PARENT_F1, TASK_2, { version: before.version });
      assert.deepEqual([stale.state, stale.code], ["invalidated", "DUTY_VERSION_STALE"]);
      const current = await signUp(PARENT_F1, TASK_2);
      assert.deepEqual([current.state, current.code], ["conflict", "DUTY_CLOSED"]);
      assert.equal(await places(TASK_2), 0);
    });

    it("outdated screen: a page read before the start, sent after it, is refused with DUTY_CLOSED and adds no place (FR1.3)", async () => {
      const before = await duty(PARENT_F1, TASK_2);
      assert.equal(before.state, "available");
      // Time passing does not change the duty's version; moving the start here does, so the current version is sent.
      await startedOneMinuteAgo(TASK_2);
      const result = await signUp(PARENT_F1, TASK_2);
      assert.deepEqual([result.state, result.code], ["conflict", "DUTY_CLOSED"]);
      assert.equal(await places(TASK_2), 0);
    });

    it("repeated click: the same sign-up key twice gives one place and a replayed answer", async () => {
      const key = nextKey("qa36-again");
      const version = await taskVersion(TASK_2);
      assert.equal((await signUp(PARENT_F1, TASK_2, { key, version })).state, "success");
      const again = await signUp(PARENT_F1, TASK_2, { key, version });
      assert.deepEqual([again.state, again.code], ["success", "replayed"]);
      assert.equal(await places(TASK_2), 1);
    });

    it("two at once: two families signing up for the last place, exactly one succeeds and the other then reads full", async () => {
      const version = await taskVersion(TASK_2);
      const [holder, waiter] = [await openDatabase(), await openDatabase()];
      try {
        await useSchema(holder, schema);
        await useSchema(waiter, schema);
        const held = await callAndHold(holder, schema, PARENT_F1, "duty_sign_up($1, $2, $3)", [
          nextKey("qa36-first"),
          TASK_2,
          version,
        ]);
        const second = signUp(PARENT_F2, TASK_2, { version, client: waiter });
        await waitUntilBlocked(db, waiter);
        await holder.query("commit");
        assert.equal((held as Result).state, "success");
        const answer = await second;
        assert.notEqual(answer.state, "success", JSON.stringify(answer));
      } finally {
        await holder.query("rollback");
        await holder.end();
        await waiter.end();
      }
      assert.equal(await places(TASK_2), 1);
      assert.deepEqual(stateAndBlock(await duty(PARENT_F2, TASK_2)), ["full", null]);
    });
  });
}
