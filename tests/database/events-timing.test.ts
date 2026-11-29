import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import { buildSeedPlan } from "../../scripts/db/seed/index.ts";
import { callFunction, nextKey } from "./directory-support.ts";
import {
  ensureAccount,
  lockSchemas,
  openDatabase,
  prepareSchema,
  report,
  useSchema,
} from "./stack-support.ts";

/**
 * The speed limit of saving and cancelling an event (U10, NFR9.2) on the large seed, in a worker copy only. For each
 * command there is one warm-up and then five measured committed calls as a signed-in account that may manage the event,
 * each from the same starting state; every measured run must stay under the limit and the median and worst are reported.
 * Set-up and checks are not timed. Every run asserts what the call did, so a refused or empty call cannot pass.
 *
 * The seed dates its events from the moment it runs, so this check gives the measured event and its tasks its own dates:
 * a Saturday at 10:00 Budapest time, in the fifth week after the current one. The weekday and the clock times are the
 * same on every run day, and the event is always ahead. The seed has only a few sign-ups, so one invented sign-up and
 * food offer per parent with an account is added in this copy. All data is invented.
 *
 * Cancelling is timed twice: on the seed event with the most open tasks, which has only a few, and then on a second,
 * invented event of the same group with many open tasks. That second event is made after the seed event was chosen and
 * measured, so the first case still measures the seed.
 */

/** NFR9.2: saving an event with its notices and cancelling an event with its open tasks. */
const COMMAND_LIMIT_MS = 2000;
const RUNS = 5;
const SCHEMA = "worker_1";
/** BR103.1: at most 10 notices of at most 300 characters each. */
const NOTICES = 10;
const NOTICE_CHARACTERS = 300;
const WEEKS_AHEAD = 5;
/** The invented event with many open tasks. Each task has one family's place, so each has two reminder jobs. */
const MANY_TASKS = 30;
const MANY_TASK_REMINDERS = 60;
const BASE = { title: "Időmérési próbaünnep", location: "Próbaterem" } as const;
const EVENT_NOTICE_KINDS = ["event_new", "event_changed", "event_cancelled"];

type Result = Awaited<ReturnType<typeof callFunction>>;

interface EventRow {
  title: string;
  location: string;
  status: string;
  version: number;
  startsAt: string;
  endsAt: string;
}

const noticeLines = (label: string): string[] =>
  Array.from({ length: NOTICES }, (_, index) =>
    `${label} ${index + 1}: kitalált tudnivaló az időméréshez. `
      .repeat(10)
      .slice(0, NOTICE_CHARACTERS)
      .trim(),
  );

describe(`event command timings on the large seed in ${SCHEMA}`, () => {
  let db: pg.Client;
  let organization = "";
  let eventId = "";
  let groupId: string | null = null;
  let manager = "";
  let managerParent: string | null = null;
  let taskIds: string[] = [];
  /** Every parent the change and the cancellation must tell, in id order. */
  let recipients: string[] = [];
  let starts = "";
  let ends = "";
  let laterStarts = "";
  let laterEnds = "";

  const count = async (sql: string, values: unknown[] = []) =>
    Number((await db.query(sql, values)).rows[0].count);

  const ids = async (sql: string, values: unknown[] = []) =>
    (await db.query(sql, values)).rows.map((row) => String(row.id));

  before(async () => {
    db = await openDatabase();
    await lockSchemas(db, [SCHEMA]);
    await prepareSchema(db, SCHEMA);
    await seedSchema(
      { ...defaultSeedDeps(), log: () => undefined },
      { schema: SCHEMA, size: "large" },
    );
    await useSchema(db, SCHEMA);
    const plan = buildSeedPlan(SCHEMA, "large");
    organization = plan.organization.id;
    // The seeded accounts get a sign-in session, so the functions can be called as them.
    for (const account of plan.accounts) {
      await ensureAccount(db, { id: account.id, organization, email: account.email });
    }
    await chooseEvent(plan.accounts.find((account) => account.role === "super_admin")!.id);
    await setOwnDates();
    recipients = await addSignUpsAndOffers(eventId);
    await db.query("analyze");
  });
  after(async () => {
    await db?.end();
  });

  /** The community or group event with the most open tasks, read from the database; ties go to the busiest event. */
  async function chooseEvent(superAdmin: string): Promise<void> {
    const events = (
      await db.query(
        `select e.id, e.group_id as "groupId", count(t.id)::int as "openTasks",
                (select count(*)::int from event_signups s where s.event_id = e.id)
                  + (select count(*)::int from food_offers o where o.event_id = e.id)
                  + (select count(*)::int from assignments a join tasks x on x.id = a.task_id
                      where x.event_id = e.id and a.status <> 'removed') as busy
           from events e
           left join tasks t on t.event_id = e.id and t.status = 'open'
          where e.status = 'planned'
          group by e.id
          order by "openTasks" desc, busy desc, e.id`,
      )
    ).rows as { id: string; groupId: string | null; openTasks: number; busy: number }[];
    const chosen = events[0];
    assert.ok(chosen && chosen.openTasks > 0, "the large seed has an event with open tasks");
    eventId = chosen.id;
    groupId = chosen.groupId;
    taskIds = await ids(
      "select id from tasks where event_id = $1 and status = 'open' order by id",
      [eventId],
    );
    assert.equal(taskIds.length, Math.max(...events.map((event) => event.openTasks)));
    assert.equal(
      await count("select count(*) from tasks where event_id = $1", [eventId]),
      taskIds.length,
      "every task of the event is open",
    );
    // A group event is saved by its group's coordinator, a community event by the super admin.
    manager = superAdmin;
    if (groupId) {
      const coordinator = (
        await db.query(
          `select subject_id from app_role_grants
            where role = 'group_admin' and scope_type = 'group' and scope_id = $1 and revoked_at is null
            order by subject_id limit 1`,
          [groupId],
        )
      ).rows[0] as { subject_id: string } | undefined;
      assert.ok(coordinator, "the event's group has a coordinator");
      manager = coordinator.subject_id;
    }
    managerParent =
      (
        await ids("select id from parents where account_id = $1 and status = 'active'", [manager])
      )[0] ?? null;
    report(
      `large seed in ${SCHEMA}: ${events.length} planned events (open tasks: ${events.map((event) => event.openTasks).join(", ")}); measured: a ${groupId ? "working group" : "community"} event with ${taskIds.length} open tasks, saved by ${groupId ? "its coordinator" : "the super admin"}`,
    );
  }

  /** Dates made here: the event on a Saturday 10:00 to 14:00 Budapest time, its tasks that morning. */
  async function setOwnDates(): Promise<void> {
    const dates = (
      await db.query(
        `with day as (
           select date_trunc('week', now() at time zone 'Europe/Budapest')
                    + make_interval(weeks => $1::integer, days => 5) as d)
         select ((d + interval '10 hours') at time zone 'Europe/Budapest')::text as starts,
                ((d + interval '14 hours') at time zone 'Europe/Budapest')::text as ends,
                ((d + interval '11 hours') at time zone 'Europe/Budapest')::text as "laterStarts",
                ((d + interval '15 hours') at time zone 'Europe/Budapest')::text as "laterEnds"
           from day`,
        [WEEKS_AHEAD],
      )
    ).rows[0] as { starts: string; ends: string; laterStarts: string; laterEnds: string };
    ({ starts, ends, laterStarts, laterEnds } = dates);
    for (const [index, task] of taskIds.entries()) {
      await db.query(
        `update tasks
            set starts_at = $2::timestamptz - make_interval(hours => $3::integer),
                ends_at = $2::timestamptz - make_interval(hours => $3::integer - 1)
          where id = $1`,
        [task, starts, index + 1],
      );
    }
    await restoreEvent();
    const set = (
      await db.query(
        `select extract(isodow from starts_at at time zone 'Europe/Budapest')::int as weekday,
                to_char(starts_at at time zone 'Europe/Budapest', 'HH24:MI') as clock,
                starts_at > now() + interval '28 days' as ahead
           from events where id = $1`,
        [eventId],
      )
    ).rows[0];
    assert.deepEqual(set, { weekday: 6, clock: "10:00", ahead: true });
  }

  /**
   * One invented sign-up and food offer on the event for every parent with an account, the manager's own included.
   * Returns the parents a change or a cancellation must then tell: all of them but the manager.
   */
  async function addSignUpsAndOffers(target: string): Promise<string[]> {
    const parents = `from parents p
      join accounts a on a.id = p.account_id and a.status = 'active'
     where p.organization_id = $1 and p.status = 'active' and p.family_id is not null`;
    const everyone = await ids(`select p.id ${parents} order by p.id`, [organization]);
    await db.query(
      `insert into event_signups (organization_id, event_id, parent_id, family_id, note)
       select $1, $2, p.id, p.family_id, 'Kitalált jelentkezés az időméréshez' ${parents}`,
      [organization, target],
    );
    await db.query(
      `insert into food_offers (organization_id, event_id, parent_id, category, text)
       select $1, $2, p.id, 'savoury', 'Kitalált sós sütemény' ${parents}`,
      [organization, target],
    );
    assert.ok(everyone.length >= 30, `${everyone.length} parents with an account`);
    if (managerParent) assert.ok(everyone.includes(managerParent));
    const toTell = everyone.filter((parent) => parent !== managerParent);
    report(
      `sign-ups on the event: ${await count("select count(*) from event_signups where event_id = $1", [target])}, food offers: ${await count("select count(*) from food_offers where event_id = $1", [target])}, parents to tell: ${toTell.length} (the caller is left out)`,
    );
    return toTell;
  }

  const eventRow = async (target = eventId) =>
    (
      await db.query(
        `select title, location, status, version, starts_at::text as "startsAt", ends_at::text as "endsAt"
           from events where id = $1`,
        [target],
      )
    ).rows[0] as EventRow;

  const restoreEvent = (target = eventId) =>
    db.query(
      `update events set title = $2, location = $3, starts_at = $4, ends_at = $5, status = 'planned'
        where id = $1`,
      [target, BASE.title, BASE.location, starts, ends],
    );

  const removeEventNotifications = async (target: string) => {
    await db.query("delete from email_deliveries where target_id = $1 and kind = any($2)", [
      target,
      EVENT_NOTICE_KINDS,
    ]);
    await db.query("delete from notifications where target_ref = $1 and kind = any($2)", [
      target,
      EVENT_NOTICE_KINDS,
    ]);
  };

  /** The one starting state: a planned event with its base values and none of its notifications sent. */
  async function startingState(target = eventId): Promise<EventRow> {
    await removeEventNotifications(target);
    await restoreEvent(target);
    const row = await eventRow(target);
    assert.deepEqual([row.title, row.location, row.status], [BASE.title, BASE.location, "planned"]);
    return row;
  }

  const allNotifications = () => count("select count(*) from notifications");

  /** The call told exactly the expected parents, once each, in the app and by e-mail, and made no other notice. */
  async function assertTold(kind: string, madeBefore: number, target = eventId): Promise<void> {
    assert.deepEqual(
      await ids(
        "select parent_id as id from notifications where target_ref = $1 and kind = $2 order by parent_id",
        [target, kind],
      ),
      recipients,
    );
    assert.deepEqual(
      await ids(
        "select parent_id as id from email_deliveries where target_id = $1 and kind = $2 order by parent_id",
        [target, kind],
      ),
      recipients,
    );
    assert.equal((await allNotifications()) - madeBefore, recipients.length);
  }

  const succeeded = (result: Result, version: number, target = eventId) => {
    assert.equal(result.state, "success", JSON.stringify(result));
    assert.equal(result.code, null, JSON.stringify(result));
    assert.equal(result.reference, target);
    assert.equal(result.version, version, JSON.stringify(result));
  };

  const saveEvent = (values: Record<string, unknown>, target = eventId) =>
    callFunction(db, SCHEMA, manager, "event_save($1, $2::jsonb)", [
      nextKey("event"),
      JSON.stringify({ id: target, group_id: groupId, ...values }),
    ]);

  /**
   * One warm-up and five measured runs. `prepare` is outside the clock; `act` is the one call that is timed and `check`
   * looks at what it did.
   */
  async function measure<Prepared>(
    label: string,
    steps: {
      prepare: () => Promise<Prepared>;
      act: (prepared: Prepared) => Promise<Result>;
      check: (result: Result, prepared: Prepared) => Promise<void>;
    },
  ): Promise<void> {
    const times: number[] = [];
    for (let run = 0; run <= RUNS; run += 1) {
      const prepared = await steps.prepare();
      const started = performance.now();
      const result = await steps.act(prepared);
      const elapsed = performance.now() - started;
      await steps.check(result, prepared);
      if (run > 0) times.push(elapsed);
    }
    assert.equal(times.length, RUNS);
    const sorted = [...times].sort((a, b) => a - b);
    const median = sorted[Math.floor(RUNS / 2)]!;
    const worst = sorted[RUNS - 1]!;
    report(
      `${label} on the large seed in ${SCHEMA}: median ${median.toFixed(1)} ms, worst ${worst.toFixed(1)} ms (runs: ${times.map((time) => time.toFixed(1)).join(", ")}; ${RUNS} measured runs after one warm-up, each must be under ${COMMAND_LIMIT_MS} ms)`,
    );
    assert.ok(worst < COMMAND_LIMIT_MS, `${label}: ${worst.toFixed(0)} ms`);
  }

  it("saves an event's details and tells the people who signed up under the limit (NFR9.2)", async () => {
    await measure("save event details with the change notice", {
      prepare: async () => ({ saved: await startingState(), notices: await allNotifications() }),
      act: ({ saved }) =>
        saveEvent({
          expected_version: saved.version,
          title: BASE.title,
          location: "Másik próbaterem",
          starts_at: laterStarts,
          ends_at: laterEnds,
        }),
      check: async (result, { saved, notices }) => {
        succeeded(result, saved.version + 1);
        assert.deepEqual(await eventRow(), {
          title: BASE.title,
          location: "Másik próbaterem",
          status: "planned",
          version: saved.version + 1,
          startsAt: laterStarts,
          endsAt: laterEnds,
        });
        await assertTold("event_changed", notices);
      },
    });
    report(
      `change notice: ${recipients.length} notices and ${recipients.length} e-mails in each run`,
    );
  });

  it("saves 10 event notices under the limit (NFR9.2, BR103)", async () => {
    const sent = noticeLines("Új sor");
    const earlier = noticeLines("Régi sor");
    assert.equal(sent.length, NOTICES);
    assert.ok(sent.every((line) => line.length >= NOTICE_CHARACTERS - 1));
    const storedNotices = async () =>
      (
        await db.query(
          "select position, text from event_notices where event_id = $1 order by position",
          [eventId],
        )
      ).rows;
    const numbered = (lines: string[]) =>
      lines.map((text, index) => ({ position: index + 1, text }));
    await measure(`save ${NOTICES} event notices (replacing ${NOTICES})`, {
      prepare: async () => {
        const saved = await startingState();
        await db.query("delete from event_notices where event_id = $1", [eventId]);
        await db.query(
          `insert into event_notices (organization_id, event_id, position, text)
           select $1, $2, l.n::integer, l.line from unnest($3::text[]) with ordinality as l(line, n)`,
          [organization, eventId, earlier],
        );
        assert.deepEqual(await storedNotices(), numbered(earlier));
        return { saved, notices: await allNotifications() };
      },
      act: ({ saved }) =>
        callFunction(db, SCHEMA, manager, "event_notices_save($1, $2, $3, $4::jsonb)", [
          nextKey("lines"),
          eventId,
          saved.version,
          JSON.stringify(sent),
        ]),
      check: async (result, { saved, notices }) => {
        succeeded(result, saved.version + 1);
        assert.deepEqual(await storedNotices(), numbered(sent));
        assert.equal((await eventRow()).version, saved.version + 1);
        assert.equal(await allNotifications(), notices, "notice lines tell nobody");
      },
    });
  });

  /**
   * Times the cancellation of one event whose given tasks are all open before every run. `open` is the number of
   * those tasks. When `expectedReminders` is given, each run must start with exactly that many queued reminder jobs.
   */
  async function measureCancellation(
    label: string,
    target: string,
    tasks: string[],
    open: number,
    expectedReminders?: number,
  ): Promise<void> {
    const tasksIn = (status: string) =>
      count("select count(*) from tasks where id = any($1) and status = $2", [tasks, status]);
    const openOfEvent = () =>
      count("select count(*) from tasks where event_id = $1 and status = 'open'", [target]);
    const closedTasks = () => count("select count(*) from tasks where status = 'closed'");
    const remindersIn = (status: string) =>
      count("select count(*) from reminder_jobs where task_id = any($1) and status = $2", [
        tasks,
        status,
      ]);
    const cancellations = () =>
      count(
        "select count(*) from audit_events where action = 'event.cancelled' and target_id::text = $1",
        [target],
      );
    let reminders = 0;
    await measure(label, {
      prepare: async () => {
        const saved = await startingState(target);
        await db.query("update tasks set status = 'open' where id = any($1)", [tasks]);
        // The reminder jobs of the open tasks are planned afresh, so the cancellation has them to cancel each time.
        await db.query(
          `delete from reminder_recipients r using reminder_jobs j
            where j.id = r.reminder_job_id and j.task_id = any($1)`,
          [tasks],
        );
        await db.query("delete from reminder_jobs where task_id = any($1)", [tasks]);
        for (const task of tasks) await db.query("select reminder_plan($1)", [task]);
        assert.equal(await openOfEvent(), open, "open tasks of the event before the cancellation");
        assert.equal(await tasksIn("open"), open);
        reminders = await remindersIn("queued");
        if (expectedReminders === undefined) {
          assert.ok(reminders > 0, "the open tasks have queued reminders");
        } else {
          assert.equal(reminders, expectedReminders, "queued reminder jobs before");
        }
        assert.equal(await remindersIn("cancelled"), 0);
        return {
          saved,
          notices: await allNotifications(),
          closed: await closedTasks(),
          audited: await cancellations(),
        };
      },
      act: ({ saved }) =>
        saveEvent(
          {
            expected_version: saved.version,
            title: saved.title,
            location: saved.location,
            starts_at: saved.startsAt,
            ends_at: saved.endsAt,
            status: "cancelled",
          },
          target,
        ),
      check: async (result, { saved, notices, closed, audited }) => {
        succeeded(result, saved.version + 1, target);
        const now = await eventRow(target);
        assert.deepEqual([now.status, now.version], ["cancelled", saved.version + 1]);
        assert.equal(await openOfEvent(), 0, "no task of the event stays open");
        assert.equal(await tasksIn("closed"), open, "tasks of the event closed");
        assert.equal((await closedTasks()) - closed, open, "no other task is closed");
        assert.equal(await remindersIn("queued"), 0, "no reminder stays queued");
        assert.equal(
          await remindersIn("cancelled"),
          reminders,
          "the queued reminders are cancelled",
        );
        assert.equal((await cancellations()) - audited, 1);
        await assertTold("event_cancelled", notices, target);
      },
    });
    report(
      `${label}: ${open} open tasks before, ${open} closed after, ${reminders} queued reminder jobs cancelled, ${recipients.length} notices and ${recipients.length} e-mails in each run`,
    );
  }

  it("cancels the event with the most open tasks under the limit (NFR9.2, BR118.1)", async () => {
    await measureCancellation(
      `cancel the seed event with ${taskIds.length} open tasks`,
      eventId,
      taskIds,
      taskIds.length,
    );
  });

  // This case runs last, so the cases above measure the seed before the invented tasks exist.
  it("cancels an invented event with 30 open tasks under the limit (NFR9.2, BR118.1)", async () => {
    const bigEvent = (
      await db.query(
        `insert into events (organization_id, group_id, title, location, starts_at, ends_at)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [organization, groupId, BASE.title, BASE.location, starts, ends],
      )
    ).rows[0]?.id as string;

    // Each invented task ends before the event starts, at its own five-minute slot.
    const bigTasks = await ids(
      `insert into tasks (organization_id, group_id, event_id, title, capacity, starts_at, ends_at)
       select $1, $2, $3, 'Időmérési feladat ' || n, 2,
              $4::timestamptz - make_interval(mins => n::int * 5),
              $4::timestamptz - make_interval(mins => n::int * 5 - 5)
         from generate_series(1, $5::int) as n
       returning id`,
      [organization, groupId, bigEvent, starts, MANY_TASKS],
    );
    assert.equal(bigTasks.length, MANY_TASKS);

    const places = await db.query(
      `with holders as (
         select id, row_number() over (order by id) - 1 as n, count(*) over () as total
           from families where organization_id = $1 and status = 'active'
       ), chosen as (
         select id, row_number() over (order by id) - 1 as n from unnest($2::uuid[]) as t(id)
       )
       insert into assignments (organization_id, task_id, family_id, source)
       select $1, c.id, h.id, 'admin_assign' from chosen c join holders h on h.n = c.n % h.total
       returning id`,
      [organization, bigTasks],
    );
    assert.equal(places.rowCount, MANY_TASKS, "one family place on every invented task");

    // The same parents have signed up and offered food, so the same people are to be told.
    assert.deepEqual(await addSignUpsAndOffers(bigEvent), recipients);
    await db.query("analyze");

    await measureCancellation(
      `cancel an invented event with ${MANY_TASKS} open tasks`,
      bigEvent,
      bigTasks,
      MANY_TASKS,
      MANY_TASK_REMINDERS,
    );
  });
});
