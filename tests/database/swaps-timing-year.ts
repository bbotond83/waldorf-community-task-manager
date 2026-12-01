import assert from "node:assert/strict";
import type { SqlClient } from "../../scripts/db/common.ts";

/**
 * Keeps the swap speed checks on the 30-family seed independent of today's date. The seed has a fixed school year; once
 * it is over the seed makes no weekend pick, every rota and animal care duty lies in the past, and the administrator's
 * swap list (which shows the ended swaps of the current school year) no longer shows new ones. So after seeding, the
 * checks move that year in their own copy so that this week is always the same week of it, and make the weekend picks
 * of the weeks ahead. Everything here runs as the schema owner on a worker copy or a test schema, with `search_path`
 * set to it. The computer's clock and the seed files stay as they are.
 *
 * With `SWAP_TIMING_YEAR_ENDED=1` the seeded year is first put into the state it has after it ended, to show that the
 * checks do not need the real year to be running.
 */

type Db = Pick<SqlClient, "query">;

/** This week is the thirteenth week of the moved school year. */
const WEEKS_OF_THE_YEAR_BEFORE_THIS_ONE = 12;
/** The weekend picks of weeks after today the checks need, as many as the seed makes. */
export const FUTURE_WEEKEND_PICKS = 6;
/** The duties whose dates belong to the school year; the seed's other duties are dated from the day it runs. */
const YEAR_DUTY_ORIGINS = ["rota_week", "weekend_slot", "animal_slot"];

export interface SchoolYearState {
  startsOn: string;
  endsOn: string;
  today: string;
  containsToday: boolean;
  futurePicks: number;
  futureRotaDuties: number;
}

export async function schoolYearState(db: Db): Promise<SchoolYearState> {
  const { rows } = await db.query(
    `select y.starts_on::text as "startsOn", y.ends_on::text as "endsOn", school_today()::text as today,
            school_today() between y.starts_on and y.ends_on as "containsToday",
            (select count(*)::int from weekend_picks pk join rota_weeks w on w.id = pk.rota_week_id
              where w.week_start > school_today()) as "futurePicks",
            (select count(*)::int from tasks t where t.origin_kind = 'rota_week' and t.starts_at > now())
              as "futureRotaDuties"
       from school_years y`,
  );
  assert.equal(rows.length, 1, "the seed has one school year");
  return rows[0] as unknown as SchoolYearState;
}

/** Moves the school year and everything dated by it by whole weeks, keeping weekdays and Budapest clock times. */
async function moveSchoolYear(db: Db, days: number): Promise<void> {
  assert.equal(Math.abs(days % 7), 0, "the year moves by whole weeks");
  if (days === 0) return;
  // The dated rows are unique by date, so they go far away first and cannot meet each other on the way.
  const away = 7 * 10_000;
  await db.query("begin");
  try {
    await db.query(
      `update school_years set starts_on = starts_on + $1::integer, ends_on = ends_on + $1::integer,
              changeover_date = changeover_date + $1::integer`,
      [days],
    );
    for (const [table, column] of [
      ["break_weeks", "week_start"],
      ["rota_weeks", "week_start"],
      ["animal_slots", "slot_date"],
    ]) {
      await db.query(`update ${table} set ${column} = ${column} + $1::integer`, [away]);
      await db.query(`update ${table} set ${column} = ${column} + $1::integer`, [days - away]);
    }
    await db.query(
      `update tasks
          set starts_at = ((starts_at at time zone 'Europe/Budapest') + make_interval(days => $1::integer))
                            at time zone 'Europe/Budapest',
              ends_at = ((ends_at at time zone 'Europe/Budapest') + make_interval(days => $1::integer))
                          at time zone 'Europe/Budapest'
        where origin_kind = any($2)`,
      [days, YEAR_DUTY_ORIGINS],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

/** The state the seed leaves after its year: the year is over and no weekend pick was made. */
async function endSchoolYear(db: Db): Promise<void> {
  const { rows } = await db.query(
    "select ((ends_on - school_today()) / 7 + 1) * 7 as days from school_years",
  );
  await moveSchoolYear(db, -Math.max(0, Number(rows[0]?.days)));
  // Without a pick, a weekend slot is held by the family of the weekend.
  await db.query(
    `update assignments a set family_id = ww.family_id, source = 'rota_publish'
       from weekend_picks pk
       join weekend_slots s on s.id = pk.weekend_slot_id
       join rota_weeks ww on ww.id = s.weekend_week_id
       join tasks t on t.origin_kind = 'weekend_slot' and t.origin_id = s.id
      where a.task_id = t.id and a.status <> 'removed'`,
  );
  await db.query("delete from weekend_picks");
}

/** Makes picks for the next weeks that still lack one, through the database's own pick rules. */
async function addFutureWeekendPicks(db: Db): Promise<void> {
  const { rows: weeks } = await db.query(
    `select w.id as week, a.version
       from rota_weeks w
       join rota_weeks ww on ww.plan_id = w.plan_id and ww.week_start = w.week_start and ww.job = 'weekend_animal_care'
       join weekend_slots s on s.weekend_week_id = ww.id and s.slot = 'saturday_opening'
       join tasks t on t.origin_kind = 'weekend_slot' and t.origin_id = s.id
       join assignments a on a.task_id = t.id and a.status <> 'removed' and a.family_id = ww.family_id
      where w.job = 'indoor_cleaning' and w.family_id is not null and ww.family_id <> w.family_id
        and w.week_start > school_today()
        and not exists (select 1 from weekend_picks pk where pk.rota_week_id = w.id)
      order by w.week_start`,
  );
  for (const { week, version } of weeks) {
    if ((await schoolYearState(db)).futurePicks >= FUTURE_WEEKEND_PICKS) return;
    try {
      await db.query("select weekend_pick_step($1, 'saturday_opening', $2, 'family', now())", [
        week,
        version,
      ]);
    } catch (error) {
      // A week the rules refuse a pick for is passed over; anything else is a fault.
      if ((error as { code?: string }).code !== "U3R00") throw error;
    }
  }
}

/**
 * Moves a freshly seeded copy's school year, with everything dated by it, so that this week is its thirteenth week.
 * Answers how many days it moved. It makes no weekend pick.
 */
export async function moveSeedYearAroundToday(db: Db): Promise<number> {
  const { rows } = await db.query(
    `select (date_trunc('week', school_today()::timestamp)::date - 7 * $1::integer)
              - date_trunc('week', starts_on::timestamp)::date as days
       from school_years`,
    [WEEKS_OF_THE_YEAR_BEFORE_THIS_ONE],
  );
  assert.equal(rows.length, 1, "the seed has one school year");
  const days = Number(rows[0]?.days);
  await moveSchoolYear(db, days);
  return days;
}

/**
 * Prepares the dates of a freshly seeded copy and returns the resulting state. It fails if the copy cannot be given a
 * running school year with enough weekend picks ahead.
 */
export async function prepareSwapTimingYear(
  db: Db,
  log: (line: string) => void,
): Promise<SchoolYearState> {
  if (process.env.SWAP_TIMING_YEAR_ENDED) {
    await endSchoolYear(db);
    const ended = await schoolYearState(db);
    assert.ok(ended.endsOn < ended.today, `the year has ended: ${JSON.stringify(ended)}`);
    assert.deepEqual(
      [ended.containsToday, ended.futurePicks, ended.futureRotaDuties],
      [false, 0, 0],
      "an ended year has no pick and no rota duty ahead",
    );
    log(
      `simulated ended school year: ${ended.startsOn} to ${ended.endsOn}, today ${ended.today}, 0 weekend picks, 0 rota duties ahead`,
    );
  }
  const days = await moveSeedYearAroundToday(db);
  await addFutureWeekendPicks(db);
  const state = await schoolYearState(db);
  assert.ok(state.containsToday, `the year contains today: ${JSON.stringify(state)}`);
  assert.ok(state.futurePicks >= FUTURE_WEEKEND_PICKS, `picks ahead: ${JSON.stringify(state)}`);
  assert.ok(state.futureRotaDuties > 0, `rota duties ahead: ${JSON.stringify(state)}`);
  log(
    `school year of the checks: ${state.startsOn} to ${state.endsOn} (moved ${days} days), today ${state.today}, ${state.futurePicks} weekend picks and ${state.futureRotaDuties} rota duties ahead`,
  );
  return state;
}
