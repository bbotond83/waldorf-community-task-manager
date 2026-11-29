import { expect, test, type Page } from "@playwright/test";
import { loadToolingSettings, type SqlClient } from "../../scripts/db/common.ts";
import { connectLocalStack } from "../../scripts/db/local-guard.ts";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import { defaultCommandDeps } from "../../scripts/db/seed-support.ts";
import { seedAccount, seedId } from "../../scripts/db/seed/index.ts";
import { prepareSwapTimingYear } from "../database/swaps-timing-year.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Times a working group's recurring duties page, the family's recurring duties page and the duty card of a water week
 * with its bottle-cleaning line on the 30-family set with a year of duties (NFR9.1: under 2 seconds each). The seeded
 * school year is moved in this schema so that it is running on any day, and the seeded occurrences are replaced by a
 * full year of them, dated from the database's own "today" and made with the database's own due-date function.
 * The spec does nothing unless `RECURRING_TIMING` is set, so the ordinary runs never fill the schema with the large set.
 */
test.skip(
  !process.env.RECURRING_TIMING,
  "set RECURRING_TIMING=1 to time the recurring-duty pages on the 30-family set",
);

const LIMIT_MS = 2000;
const RUNS = 5;
const FAMILIES = 30;
/** The most older entries the group page keeps in its folded history list. */
const HISTORY_ENTRIES = 50;

/** What the lists of the pages hold: open duties up to 60 days overdue and finished ones of the last 14 days. */
const ON_THE_CURRENT_LIST = `((o.status = 'open' and o.due_date >= school_today() - 60)
  or (o.status <> 'open' and o.due_date >= school_today() - 14))`;
const OLDER_THAN_60_DAYS = "o.due_date < school_today() - 60";

type Db = Pick<SqlClient, "query">;

interface Card {
  id: string;
  /** `done`, `skipped`, `overdue` (open, past its date) or `ahead` (open, due today or later). */
  state: string;
}

interface ListExpectation {
  cards: Card[];
  /** Occurrences of the same owner that are older than 60 days: none of them may be a card. */
  olderIds: string[];
  /** Occurrences of the same owner that are not on the current list. */
  offTheList: number;
}

interface Prepared {
  familyNumber: number;
  groupId: string;
  group: ListExpectation;
  family: ListExpectation;
  dutyId: string;
  bottle: Card[];
}

const world = bindSeededSchema({ seed: false });
let prepared: Prepared;

const seedLarge = (schema: string) =>
  seedSchema({ ...defaultSeedDeps(), log: () => undefined }, { schema, size: "large" });

test.beforeAll(async () => {
  const schema = world().schema;
  await seedLarge(schema);
  prepared = await prepareData(schema);
});

/** The session setting that only the weekday check sets: the day `school_today()` answers on that connection. */
const REFERENCE_DAY = "recurring_timing.today";

/** Runs work on a fresh connection as the schema owner, with `search_path` set to this spec's schema. */
async function inSchema<T>(schema: string, work: (db: Db) => Promise<T>): Promise<T> {
  const deps = defaultCommandDeps();
  const client = await connectLocalStack(loadToolingSettings(deps), deps.connect);
  try {
    await client.query(`set search_path to "${schema}", pg_catalog`);
    return await work(client);
  } finally {
    await client.end();
  }
}

const readSchoolToday = (schema: string): Promise<string> =>
  inSchema(schema, async (db) => {
    const { rows } = await db.query(
      "select pg_get_functiondef('school_today()'::regprocedure) as definition",
    );
    return String(rows[0]?.definition);
  });

const repairHint = (schema: string) => `Repair it with: npm run db:worker -- ${schema} --reset`;

/**
 * The definition of `school_today()` to put back after a weekday check. A run that was killed before it could put the
 * function back leaves the stand-in behind; saving that as the original would keep it for good, so it is refused.
 */
async function originalSchoolToday(schema: string): Promise<string> {
  const definition = await readSchoolToday(schema);
  if (definition.includes("recurring_timing")) {
    throw new Error(
      `school_today() in schema ${schema} is still the stand-in of an earlier weekday check, not the original. ${repairHint(schema)}`,
    );
  }
  return definition;
}

/** Puts the saved definition back on a connection of its own, so a broken or failed one cannot stop it. */
async function restoreSchoolToday(schema: string, original: string): Promise<void> {
  try {
    await inSchema(schema, (db) => db.query(original));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `school_today() in schema ${schema} could not be put back (${reason}). ${repairHint(schema)}`,
      { cause: error },
    );
  }
}

/**
 * Lets this one connection choose what `school_today()` of this spec's schema answers: a day of the current week
 * (0 is Monday). Every other connection, and this one without the setting, still gets the real Budapest date, so even
 * an interrupted run leaves the schema answering as before. The caller must have saved the original function and put it
 * back, also when this fails part way: resetting a worker schema empties its tables and keeps its functions. The
 * computer's clock stays.
 */
async function pretendWeekday(db: Db, weekday: number): Promise<void> {
  await db.query(
    `create or replace function school_today() returns date language sql stable set search_path from current
     as $$ select coalesce(nullif(current_setting('${REFERENCE_DAY}', true), '')::date,
                           (now() at time zone 'Europe/Budapest')::date) $$`,
  );
  await db.query(
    `select set_config('${REFERENCE_DAY}',
              (date_trunc('week', now() at time zone 'Europe/Budapest')::date + $1::integer)::text, false)`,
    [weekday],
  );
  const { rows } = await db.query("select extract(isodow from school_today())::int as day");
  expect(rows[0]?.day, "the pretended weekday").toBe(weekday + 1);
}

const log = (line: string) => console.log(`RECURRING_TIMING ${line}`);

/** The occurrences of one owner, split into what a page must show and what it must leave off. */
async function expectation(db: Db, owner: string, values: unknown[]): Promise<ListExpectation> {
  const { rows } = await db.query(
    `select o.id::text as id,
            case when o.status <> 'open' then o.status
                 when o.due_date < school_today() then 'overdue' else 'ahead' end as state,
            ${ON_THE_CURRENT_LIST} as current, ${OLDER_THAN_60_DAYS} as older
       from recurring_occurrences o join recurring_schedules s on s.id = o.schedule_id
      where ${owner}`,
    values,
  );
  const all = rows as unknown as (Card & { current: boolean; older: boolean })[];
  return {
    cards: all.filter((row) => row.current).map(({ id, state }) => ({ id, state })),
    olderIds: all.filter((row) => row.older).map((row) => row.id),
    offTheList: all.filter((row) => !row.current).length,
  };
}

/**
 * Fills a year of occurrences up to 14 days ahead, all open. Every active schedule starts on the Monday 52 weeks before
 * this week, and the database's due-date function says which dates exist.
 */
async function fillYear(db: Db): Promise<void> {
  await db.query("delete from recurring_occurrences");
  await db.query(
    `update recurring_schedules
        set start_date = date_trunc('week', school_today()::timestamp)::date - 7 * 52`,
  );
  await db.query(
    `insert into recurring_occurrences (id, organization_id, schedule_id, due_date, rota_week_id)
     select md5(s.id::text || ':' || d.due_date::text)::uuid, s.organization_id, s.id, d.due_date, d.rota_week_id
       from recurring_schedules s
      cross join lateral recurring_due_dates(s, school_today() - 365, school_today() + 14) d
      where s.is_active`,
  );
}

/**
 * Settles the past dates (of one schedule, or of all) by how recent each is within its own schedule, counting from 1:
 * the latest is skipped, the one before it done, the third left open, and so on in threes. Nothing depends on ids, which
 * differ between the browser projects' schemas. A weekly schedule without a season therefore has, on every weekday, a
 * skipped date at most 7 days back and a done one at most 14 days back (both on the current list) and an overdue one at
 * most 21 days back. The latest past bottle cleaning stays open, so its duty card has Kész.
 */
async function settlePast(
  db: Db,
  superAdminAccountId: string,
  scheduleId: string | null,
): Promise<void> {
  const past = (parameter: string) => `with ranked as (
      select o.id, s.owner_kind, row_number() over (partition by s.id order by o.due_date desc) as latest
        from recurring_occurrences o join recurring_schedules s on s.id = o.schedule_id
       where o.due_date < school_today() and (${parameter}::uuid is null or s.id = ${parameter}::uuid)
    ), settled as (
      select id, case latest % 3 when 1 then 'skipped' when 2 then 'done' else 'open' end as turn from ranked
       where not (owner_kind = 'rota_week' and latest = 1)
    )`;
  await db.query(
    `${past("$2")}
     update recurring_occurrences o
        set status = 'skipped', skipped_reason = 'Kitalált indok: rossz idő volt.',
            skipped_at = least(((o.due_date + 1)::timestamp + interval '9 hours') at time zone 'Europe/Budapest', now()),
            skipped_by_account_id = $1::uuid
       from settled where settled.id = o.id and settled.turn = 'skipped'`,
    [superAdminAccountId, scheduleId],
  );
  // The ranking is taken over all past dates again, so the same occurrences keep the same turn.
  await db.query(
    `${past("$1")}
     update recurring_occurrences o
        set status = 'done', done_by_parent_id = who.parent_id,
            done_at = least(((o.due_date + 1)::timestamp + interval '12 hours') at time zone 'Europe/Budapest', now())
       from settled
       join lateral (
         select coalesce(
                  (select m.parent_id from group_memberships m
                    where s.owner_kind = 'group' and m.group_id = s.working_group_id and m.status = 'active'
                    order by m.parent_id limit 1),
                  (select p.id from parents p where s.owner_kind = 'family' and p.family_id = s.family_id
                    order by p.id limit 1),
                  (select p.id from parents p join rota_weeks rw on rw.id = o2.rota_week_id
                    where s.owner_kind = 'rota_week' and p.family_id = rw.family_id order by p.id limit 1)
                ) as parent_id
           from recurring_occurrences o2 join recurring_schedules s on s.id = o2.schedule_id
          where o2.id = settled.id) who on who.parent_id is not null
      where settled.id = o.id and settled.turn = 'done'`,
    [scheduleId],
  );
}

/** A schedule of this kind, active and with no season, is what `settlePast` can guarantee the three states from. */
const WEEKLY_ALL_YEAR =
  "s.is_active and s.interval_kind = 'weeks' and s.interval_count = 1 and s.season_from_month is null";

/**
 * Runs the setup, as of today or as of a pretended weekday. With a pretended day, the original `school_today()` is
 * saved before anything is replaced and put back whatever fails afterwards.
 */
async function prepareData(schema: string, weekday?: number): Promise<Prepared> {
  if (weekday === undefined) return inSchema(schema, (db) => prepareIn(db, schema));
  const original = await originalSchoolToday(schema);
  try {
    return await inSchema(schema, async (db) => {
      await pretendWeekday(db, weekday);
      return prepareIn(db, schema);
    });
  } finally {
    await restoreSchoolToday(schema, original);
  }
}

/** Prepares the dates and the year of duties as the schema owner, in this spec's schema only. */
async function prepareIn(client: Db, schema: string): Promise<Prepared> {
  await prepareSwapTimingYear(client, log);
  const families = await client.query("select count(*)::int as n from families");
  expect(families.rows[0]?.n, "families in the large set").toBe(FAMILIES);
  const superAdminAccountId = seedAccount(schema, "super-admin", "large").id;
  await fillYear(client);
  await settlePast(client, superAdminAccountId, null);

  // The group with the most duties of the year: the heaviest group page.
  const busiest = await client.query(
    `select s.working_group_id::text as id from recurring_occurrences o
         join recurring_schedules s on s.id = o.schedule_id
        where s.owner_kind = 'group'
        group by s.working_group_id order by count(*) desc, s.working_group_id limit 1`,
  );
  const groupId = String(busiest.rows[0]?.id);
  const weekly = await client.query(
    `select count(*)::int as n from recurring_schedules s
        where s.owner_kind = 'group' and s.working_group_id = $1::uuid and ${WEEKLY_ALL_YEAR}`,
    [groupId],
  );
  expect(Number(weekly.rows[0]?.n), "weekly all-year duties of the group").toBeGreaterThan(0);

  // The signed-in family holds a water week with an open bottle cleaning on the current list. A family whose first
  // parent is in the busiest group comes first, so that the family page carries that group's duties too.
  const holders = await client.query(
    `select w.family_id::text as "familyId", w.id::text as "weekId", o.due_date::text as "dueDate"
         from recurring_occurrences o
         join recurring_schedules s on s.id = o.schedule_id and s.owner_kind = 'rota_week'
         join rota_weeks w on w.id = o.rota_week_id
        where o.status = 'open' and o.due_date <= school_today() and o.due_date >= school_today() - 60
          and rota_family_for(s.rota_job, o.due_date) = w.family_id
        order by exists (select 1 from group_memberships m join parents p on p.id = m.parent_id
                          where m.group_id = $1::uuid and m.status = 'active' and p.family_id = w.family_id) desc,
                 o.due_date desc`,
    [groupId],
  );
  const holder = holders.rows[0] as { familyId: string; weekId: string; dueDate: string };
  expect(holder, "a family holding a water week with an open bottle cleaning").toBeTruthy();
  let familyNumber = 0;
  for (let n = 1; n <= FAMILIES; n += 1) {
    if (seedId(schema, `family:${n}`) === holder.familyId) familyNumber = n;
  }
  expect(familyNumber, "the number of the holding family").toBeGreaterThan(0);
  const parentId = seedId(schema, `parent:${familyNumber}:1`);

  // A weekly duty of the signed-in family's own for the whole year, so the page holds all three kinds of owner.
  const ownId = seedId(schema, "recurring:timing-family");
  await client.query(
    `insert into recurring_schedules (id, organization_id, title, category, owner_kind, family_id, interval_kind,
         interval_count, start_date)
       select $1::uuid, f.organization_id, 'Kitalált családi teendő', 'kert', 'family', f.id, 'weeks', 1,
              date_trunc('week', school_today()::timestamp)::date - 7 * 52
         from families f where f.id = $2::uuid`,
    [ownId, holder.familyId],
  );
  // Being weekly and all year, it gives the family page its skipped, done and overdue cards on every weekday.
  await client.query(
    `insert into recurring_occurrences (id, organization_id, schedule_id, due_date, rota_week_id)
       select md5(s.id::text || ':' || d.due_date::text)::uuid, s.organization_id, s.id, d.due_date, d.rota_week_id
         from recurring_schedules s
        cross join lateral recurring_due_dates(s, school_today() - 365, school_today() + 14) d
        where s.id = $1::uuid`,
    [ownId],
  );
  await settlePast(client, superAdminAccountId, ownId);

  const year = (
    await client.query(
      `select count(*)::int as total,
                (school_today() - min(due_date))::int as "oldestDaysAgo",
                (max(due_date) - school_today())::int as "latestDaysAhead",
                count(*) filter (where status = 'done')::int as done,
                count(*) filter (where status = 'skipped')::int as skipped,
                count(*) filter (where status = 'open' and due_date < school_today()
                                   and due_date >= school_today() - 60)::int as overdue,
                count(*) filter (where due_date < school_today() - 60)::int as "olderThan60Days",
                count(*) filter (where status = 'open'
                                   and due_date < school_today() - 60)::int as "openOlderThan60Days"
           from recurring_occurrences`,
    )
  ).rows[0] as Record<string, number>;
  log(`year of duties ${JSON.stringify(year)}`);
  expect(year.oldestDaysAgo, "a full year back").toBeGreaterThanOrEqual(350);
  for (const key of ["done", "skipped", "overdue", "olderThan60Days", "openOlderThan60Days"]) {
    expect(year[key], key).toBeGreaterThan(0);
  }

  const group = await expectation(
    client,
    "s.owner_kind = 'group' and s.working_group_id = $1::uuid",
    [groupId],
  );
  const family = await expectation(
    client,
    `(s.owner_kind = 'family' and s.family_id = $1::uuid)
        or (s.owner_kind = 'rota_week' and rota_family_for(s.rota_job, o.due_date) = $1::uuid)
        or (s.owner_kind = 'group' and exists (
              select 1 from group_memberships m join groups g on g.id = m.group_id and g.status = 'active'
               where m.group_id = s.working_group_id and m.parent_id = $2::uuid and m.status = 'active'))`,
    [holder.familyId, parentId],
  );
  for (const [name, list] of Object.entries({ group, family })) {
    expect(list.olderIds.length, `${name}: older than 60 days in the database`).toBeGreaterThan(0);
    for (const state of ["done", "skipped", "overdue", "ahead"]) {
      expect(
        list.cards.filter((card) => card.state === state).length,
        `${name}: ${state} cards`,
      ).toBeGreaterThan(0);
    }
  }

  const duty = await client.query(
    "select id::text as id from tasks where origin_kind = 'rota_week' and origin_id = $1::uuid",
    [holder.weekId],
  );
  expect(duty.rows, "one duty of the water week").toHaveLength(1);
  const bottle = (
    await client.query(
      `select o.id::text as id, 'overdue' as state from recurring_occurrences o
           join recurring_schedules s on s.id = o.schedule_id
          where s.owner_kind = 'rota_week' and s.rota_job = 'water_carrying' and o.due_date = $1::date
            and o.status = 'open' and o.due_date < school_today()
         union all
         select o.id::text, 'due' from recurring_occurrences o
           join recurring_schedules s on s.id = o.schedule_id
          where s.owner_kind = 'rota_week' and s.rota_job = 'water_carrying' and o.due_date = $1::date
            and o.status = 'open' and o.due_date = school_today()`,
      [holder.dueDate],
    )
  ).rows as unknown as Card[];
  expect(bottle.length, "bottle cleanings of the water week").toBeGreaterThan(0);

  await client.query("analyze");
  return {
    familyNumber,
    groupId,
    group,
    family,
    dutyId: String(duty.rows[0]?.id),
    bottle,
  };
}

const countByState = (cards: readonly Card[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const card of cards) counts[card.state] = (counts[card.state] ?? 0) + 1;
  return counts;
};

/** The cards on screen are exactly the expected ones, each in its state, and none is older than 60 days. */
async function cardsShown(
  page: Page,
  container: string,
  expected: readonly Card[],
  olderIds: readonly string[],
): Promise<void> {
  const cards = page.getByTestId(container).locator("li.recurring-card");
  await expect(cards, `${container}: cards`).toHaveCount(expected.length);
  const shown = await cards.evaluateAll((nodes) =>
    nodes.map((node) => {
      const state = node.getAttribute("data-state") ?? "";
      return {
        id: (node.getAttribute("data-testid") ?? "").replace("recurring-item-", ""),
        // On the day it is due and before it, the screen says "due" or "upcoming".
        state: state === "due" || state === "upcoming" ? "ahead" : state,
      };
    }),
  );
  const sorted = (list: readonly Card[]) => list.map((card) => `${card.id} ${card.state}`).sort();
  const wanted = expected.map((card) => ({
    id: card.id,
    state: card.state === "due" ? "ahead" : card.state,
  }));
  expect(sorted(shown), `${container}: the cards and their states`).toEqual(sorted(wanted));
  const older = new Set(olderIds);
  expect(
    shown.filter((card) => older.has(card.id)),
    `${container}: cards older than 60 days`,
  ).toEqual([]);
}

/**
 * One warm-up, then five measured loads. `load` ends when what the page is for shows: an empty or error page never
 * shows it, so it can never count as a fast load. `check` then asserts the items on screen after every load.
 */
async function timed(
  page: Page,
  name: string,
  load: () => Promise<void>,
  check: () => Promise<void>,
  counts: Record<string, unknown>,
): Promise<void> {
  const times: number[] = [];
  for (let run = 0; run <= RUNS; run += 1) {
    // A blank page between runs: the next load starts from nothing.
    await page.goto("about:blank");
    const started = Date.now();
    await load();
    const elapsed = Date.now() - started;
    await check();
    if (run > 0) times.push(elapsed);
  }
  const sorted = [...times].sort((a, b) => a - b);
  log(
    JSON.stringify({
      page: name,
      ...counts,
      medianMs: sorted[Math.floor(RUNS / 2)],
      worstMs: sorted[RUNS - 1],
      runsMs: times,
    }),
  );
  expect(times).toHaveLength(RUNS);
  for (const [index, elapsed] of times.entries()) {
    expect(elapsed, `${name}: load ${index + 1} of ${RUNS}`).toBeLessThan(LIMIT_MS);
  }
}

test("the group's and the family's recurring duties and a water week's duty card on the 30-family set", async ({
  page,
}) => {
  const { familyNumber, groupId, group, family, dutyId, bottle } = prepared;
  await signInAs(page, seedAccount(world().schema, `parent-${familyNumber}`, "large"));
  const open = async (path: string, ready: string) => {
    await page.goto(path, { waitUntil: "load" });
    await page.locator(ready).first().waitFor();
  };

  const historyShown = Math.min(HISTORY_ENTRIES, group.offTheList);
  await timed(
    page,
    "group recurring duties page",
    () =>
      open(
        `/szulo/munkacsoportok/${groupId}/ismetlodo`,
        '[data-testid="recurring-group-page"] li.recurring-card',
      ),
    async () => {
      await cardsShown(page, "recurring-group-page", group.cards, group.olderIds);
      await expect(
        page.getByTestId("recurring-history").locator("li"),
        "folded history entries",
      ).toHaveCount(historyShown);
    },
    {
      cards: group.cards.length,
      byState: countByState(group.cards),
      foldedHistoryEntries: historyShown,
      olderThan60DaysInDatabase: group.olderIds.length,
      olderThan60DaysAmongCards: 0,
    },
  );

  await timed(
    page,
    "family recurring duties page",
    () => open("/szulo/ismetlodo", '[data-testid="recurring-mine-page"] li.recurring-card'),
    () => cardsShown(page, "recurring-mine-page", family.cards, family.olderIds),
    {
      signedInFamily: familyNumber,
      cards: family.cards.length,
      byState: countByState(family.cards),
      olderThan60DaysInDatabase: family.olderIds.length,
      olderThan60DaysAmongCards: 0,
    },
  );

  await timed(
    page,
    "duty card of a water week with its bottle-cleaning line",
    () =>
      open(`/szulo/beosztas/${dutyId}`, '[data-testid="recurring-bottle-line"] li.recurring-card'),
    async () => {
      await expect(page.getByTestId("rota-card-details")).toBeVisible();
      await expect(page.getByTestId("recurring-bottle-line")).toBeVisible();
      await cardsShown(page, "recurring-bottle-line", bottle, family.olderIds);
      await expect(page.getByTestId("recurring-bottle-line").getByRole("button")).not.toHaveCount(
        0,
      );
    },
    { bottleCards: bottle.length, byState: countByState(bottle) },
  );
});

/**
 * Runs the whole setup, with every one of its assertions, once for each day Monday to Sunday of the current week, in
 * this project's schema. It opens no page: the app takes its own today from the computer's clock, so a pretended day
 * can only be checked in the database. Run it after a change to the setup, once per browser project, because the seeded
 * ids differ between their schemas.
 */
test("the setup meets its requirements on every day of the week", async () => {
  test.skip(
    !process.env.RECURRING_TIMING_WEEKDAYS,
    "also set RECURRING_TIMING_WEEKDAYS=1 to check the setup on all seven weekdays",
  );
  test.setTimeout(300_000);
  const schema = world().schema;
  const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const failed: string[] = [];
  // Refused here, before anything is reseeded, when an earlier run left its stand-in behind.
  const before = await originalSchoolToday(schema);
  for (const [weekday, name] of names.entries()) {
    await world().reseed();
    await seedLarge(schema);
    try {
      const result = await prepareData(schema, weekday);
      log(
        `weekday check ${schema} ${name}: passed ${JSON.stringify({
          signedInFamily: result.familyNumber,
          group: countByState(result.group.cards),
          groupOlderThan60Days: result.group.olderIds.length,
          groupOffTheList: result.group.offTheList,
          family: countByState(result.family.cards),
          familyOlderThan60Days: result.family.olderIds.length,
          bottle: countByState(result.bottle),
        })}`,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      log(`weekday check ${schema} ${name}: FAILED ${reason}`);
      failed.push(name);
    }
  }
  expect(await readSchoolToday(schema), "school_today() is the original function again").toBe(
    before,
  );
  expect(failed, "weekdays on which the setup fails").toEqual([]);
});
