import assert from "node:assert/strict";
import type pg from "pg";
import { YEAR_1 } from "./directory-support.ts";

/**
 * Dates counted from today, for database tests that need weeks or moments still ahead. The shared fixed school year
 * stays as it is for the tests that state facts about it; a test file that needs a running year asks for one here.
 */

const WEEKS_BEFORE_THIS_ONE = 12;
/** Long enough that the next spring clock change, at most 54 weeks ahead, lies inside the year. */
const WEEKS_OF_THE_YEAR = 80;
const DAY_MS = 86_400_000;

/**
 * Moves the test world's first school year around today: it starts on the Monday twelve weeks before this week and,
 * by default, ends on the Friday 67 weeks after it. As in the fixed year, no day of the year is after the changeover
 * date. Pass fewer `weeks` where a published rota is read: every week still ahead adds work to those reads.
 */
export async function runningSchoolYear(
  db: pg.Client,
  year: string = YEAR_1,
  weeks: number = WEEKS_OF_THE_YEAR,
): Promise<void> {
  const moved = await db.query(
    `update school_years y
        set starts_on = d.monday, ends_on = d.monday + $3::integer, changeover_date = d.monday + $3::integer + 1
       from (select date_trunc('week', school_today()::timestamp)::date - 7 * $2::integer as monday) d
      where y.id = $1`,
    [year, WEEKS_BEFORE_THIS_ONE, 7 * weeks - 3],
  );
  assert.equal(moved.rowCount, 1, "the test world has the school year");
}

/** The Budapest date `days` from today (negative for the past), as YYYY-MM-DD. */
export async function daysFromToday(db: pg.Client, days: number): Promise<string> {
  const { rows } = await db.query(
    "select to_char(school_today() + $1::integer, 'YYYY-MM-DD') as d",
    [days],
  );
  return String(rows[0].d);
}

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The last Sunday of March (spring) or October (autumn), when Budapest moves its clocks. */
function changeSunday(year: number, season: "spring" | "autumn"): string {
  const lastDay = new Date(Date.UTC(year, season === "spring" ? 2 : 9, 31));
  return addDays(lastDay.toISOString().slice(0, 10), -lastDay.getUTCDay());
}

/** The next clock-change Sunday of a season that begins more than `daysAhead` days from now. */
export function nextClockChange(season: "spring" | "autumn", daysAhead = 8): string {
  const earliest = Date.now() + daysAhead * DAY_MS;
  for (let year = new Date(earliest).getUTCFullYear(); ; year++) {
    const sunday = changeSunday(year, season);
    if (Date.parse(`${sunday}T00:00:00Z`) > earliest) return sunday;
  }
}

/**
 * The next last Monday of February whose week begins more than `daysAhead` days from now, with the Monday after it
 * (the first one of March): the two weeks on either side of the month boundary.
 */
export function nextFebruaryMarchTurn(daysAhead = 8) {
  const earliest = Date.now() + daysAhead * DAY_MS;
  for (let year = new Date(earliest).getUTCFullYear(); ; year++) {
    const end = new Date(Date.UTC(year, 2, 0));
    const lastOfFebruary = addDays(end.toISOString().slice(0, 10), -((end.getUTCDay() + 6) % 7));
    if (Date.parse(`${lastOfFebruary}T00:00:00Z`) > earliest) {
      return { lastOfFebruary, firstOfMarch: addDays(lastOfFebruary, 7) };
    }
  }
}

/** The next Monday in the week from 11 December that begins more than `daysAhead` days from now. */
export function nextDecemberWeek(daysAhead = 8): string {
  const earliest = Date.now() + daysAhead * DAY_MS;
  for (let year = new Date(earliest).getUTCFullYear(); ; year++) {
    const start = new Date(Date.UTC(year, 11, 11));
    const monday = addDays(`${year}-12-11`, (8 - start.getUTCDay()) % 7);
    if (Date.parse(`${monday}T00:00:00Z`) > earliest) return monday;
  }
}

/** Fails unless the database's own time zone rules move the Budapest clocks on that day, in that direction. */
export async function assertClockChange(
  db: pg.Client,
  sunday: string,
  season: "spring" | "autumn",
): Promise<void> {
  const { rows } = await db.query(
    `select extract(epoch from (($1::date + 1)::timestamp at time zone 'Europe/Budapest')
                             - ($1::date::timestamp at time zone 'Europe/Budapest'))::integer / 3600 as hours`,
    [sunday],
  );
  assert.equal(rows[0].hours, season === "spring" ? 23 : 25, `the clocks change on ${sunday}`);
}

/** The Monday of the week of a clock-change Sunday, and the day after the Sunday. */
export const mondayBefore = (sunday: string) => addDays(sunday, -6);
export const dayAfter = (sunday: string) => addDays(sunday, 1);

/** The Monday of a week about `daysAhead` days from today in which the clocks do not change. */
export async function ordinaryWeek(db: pg.Client, daysAhead = 28): Promise<string> {
  const { rows } = await db.query(
    `select to_char(m.monday, 'YYYY-MM-DD') as monday
       from (select date_trunc('week', (school_today() + $1::integer)::timestamp) + make_interval(weeks => n) as monday
               from generate_series(0, 1) as n) m
      where (m.monday + interval '7 days') at time zone 'Europe/Budapest'
              - m.monday at time zone 'Europe/Budapest' = interval '168 hours'
      order by m.monday limit 1`,
    [daysAhead],
  );
  assert.ok(rows[0], "a week without a clock change");
  return String(rows[0].monday);
}
