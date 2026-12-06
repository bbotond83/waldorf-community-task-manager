import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  GROUP_1,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  SUPER_ADMIN,
  YEAR_1,
} from "./directory-support.ts";
import { assertClockChange, nextClockChange } from "./relative-dates.ts";
import { PARENT_ROW_ADMIN_G1 } from "./working-groups-support.ts";
import {
  activePlace,
  FAMILY_1,
  PARENT_F1,
  refused,
  seedAnimalWorld,
  setStart,
  slotAfter,
} from "./animal-support.ts";

/**
 * Animal care across both Hungarian clock changes (U5, FR13.2, BR6.1 to BR6.3). The change days are the next spring and
 * autumn Sundays counted from today (relative-dates.ts), so the file passes on any run date and under the moved clock.
 * Slots exist only Monday to Friday and the clocks change on a Sunday, so the cases look at the Thursday and Friday
 * before a change and the Monday and Tuesday after it.
 *
 * BR6.2 pins the give-up limit at 24 real hours before the slot starts. `slot_give_up` and the slot list read the
 * database clock, which a test cannot place at "start minus 24 hours" for a slot weeks away, so the limit is pinned in
 * two parts: (a) for the real slots made by the calendar, 24 hours before the start is the same local clock time on the
 * previous day, so "24 real hours" and "same clock time the day before" are the same moment for every slot that can
 * exist; (b) for the same slots moved to start 24 hours and one minute (and 23 hours 59 minutes) from now, the give-up
 * and the list flag agree on both sides of the limit.
 */
const SEASONS = ["spring", "autumn"] as const;
type Season = (typeof SEASONS)[number];
const PARTS = ["morning", "afternoon"] as const;

const shift = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const isoWeekday = (day: string): number =>
  ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const minus = (time: string, hours: number): string => {
  const [h, m] = time.split(":").map(Number);
  return `${String(h! - hours).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`animal care across clock changes in ${schema}`, () => {
    let db: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
      await db.end();
    });
    // The running year holds both the next spring change and the next autumn change, and makes the year's slots.
    beforeEach(() => seedAnimalWorld(db, schema, { runningYear: true }));

    const changeDay = async (season: Season) => {
      const sunday = nextClockChange(season);
      await assertClockChange(db, sunday, season);
      return sunday;
    };
    /** The instant (ISO text) of a Budapest local day and clock time. */
    const at = async (day: string, time: string): Promise<string> =>
      String(
        (
          await db.query(
            "select to_char(($1::date + $2::time) at time zone 'Europe/Budapest' at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') as t",
            [day, time],
          )
        ).rows[0].t,
      );
    const calendarTimes = async () => {
      const row = (
        await db.query(
          "select to_char(morning_start, 'HH24:MI') as morning, to_char(afternoon_start, 'HH24:MI') as afternoon from animal_calendars where school_year_id = $1",
          [YEAR_1],
        )
      ).rows[0] as { morning: string; afternoon: string };
      return { morning: row.morning, afternoon: row.afternoon };
    };
    const slotOn = async (day: string, part: (typeof PARTS)[number]) => {
      const found = await db.query(
        `select t.id as duty_id,
                to_char(t.starts_at at time zone 'Europe/Budapest', 'YYYY-MM-DD HH24:MI') as local_start,
                to_char(t.starts_at at time zone 'UTC', 'HH24:MI') as utc_start,
                to_char((t.starts_at - interval '24 hours') at time zone 'Europe/Budapest', 'YYYY-MM-DD HH24:MI') as local_cut_off,
                t.ends_at - t.starts_at = interval '1 hour' as one_hour
           from animal_slots s join tasks t on t.id = s.duty_id where s.slot_date = $1 and s.part = $2`,
        [day, part],
      );
      assert.equal(found.rowCount, 1, `the calendar has a ${part} slot on ${day}`);
      return found.rows[0] as {
        duty_id: string;
        local_start: string;
        utc_start: string;
        local_cut_off: string;
        one_hour: boolean;
      };
    };
    const slotCount = async (day: string) =>
      Number(
        (await db.query("select count(*) from animal_slots where slot_date = $1", [day])).rows[0]
          .count,
      );

    // ---- BR6.1: a slot starts at the calendar's local time on its Hungarian day ---------------------------------

    for (const season of SEASONS) {
      it(`BR6.1 slots start at the calendar's local time, one hour long, on the days around the ${season} change`, async () => {
        const sunday = await changeDay(season);
        const times = await calendarTimes();
        // Slots exist Monday to Friday only: the change day and the day before it (Saturday) have none.
        for (const day of [shift(sunday, -1), sunday]) {
          assert.equal(
            await slotCount(day),
            0,
            `BR6.1 ${season} change ${sunday}: no slot on ${day}`,
          );
        }
        for (const offset of [-3, -2, 1, 2]) {
          const day = shift(sunday, offset);
          const before = offset < 0;
          // Budapest is one hour ahead of UTC in winter and two in summer.
          const offsetHours = before === (season === "spring") ? 1 : 2;
          for (const part of PARTS) {
            const label = `BR6.1 ${season} change ${sunday}, ${part} slot on ${day}`;
            const slot = await slotOn(day, part);
            assert.equal(slot.local_start, `${day} ${times[part]}`, `${label}: local start`);
            assert.equal(
              slot.utc_start,
              minus(times[part], offsetHours),
              `${label}: UTC start with +${offsetHours}h`,
            );
            assert.equal(slot.one_hour, true, `${label}: one hour long`);
          }
        }
      });
    }

    // ---- BR6.2: the give-up limit stays 24 hours before the start ----------------------------------------------

    const fill = async (duty: string, family: string) => {
      await db.query(
        "insert into assignments (organization_id, task_id, family_id, source) values ($1, $2, $3, 'admin_assign')",
        [ORGANIZATION, duty, family],
      );
      const place = await activePlace(db, duty);
      assert.ok(place, "the place is made");
      return place;
    };
    const listFlag = async (day: string, duty: string): Promise<boolean> => {
      const list = (await callFunction(db, schema, PARENT_F1, "animal_slots_list($1, $2, 1)", [
        YEAR_1,
        day,
      ])) as unknown as { state: string; slots: { duty_id: string; can_give_up: boolean }[] };
      assert.equal(list.state, "success", JSON.stringify(list));
      const entry = list.slots.find((slot) => slot.duty_id === duty);
      assert.ok(entry, `the slot list shows the slot of ${day}`);
      return entry.can_give_up;
    };
    const giveUp = (placeId: string, version: number) =>
      callFunction(db, schema, PARENT_F1, "slot_give_up($1, $2, $3)", [
        nextKey("give"),
        placeId,
        version,
      ]);

    /** A Friday before and a Monday after each change: the days on either side of the Sunday. */
    const CONTEXTS = [
      { name: "the Friday before", offset: -2 },
      { name: "the Monday after", offset: 1 },
    ] as const;

    for (const season of SEASONS) {
      for (const context of CONTEXTS) {
        it(`BR6.2 the give-up limit is 24 hours before the start for a slot on ${context.name} the ${season} change`, async () => {
          const sunday = await changeDay(season);
          const day = shift(sunday, context.offset);
          const times = await calendarTimes();
          const label = `BR6.2 ${season} change ${sunday}, ${context.name} (${day})`;
          // (a) 24 real hours before the start is the same local clock time the day before, for both parts.
          for (const part of PARTS) {
            const slot = await slotOn(day, part);
            assert.equal(
              slot.local_cut_off,
              `${shift(day, -1)} ${times[part]}`,
              `${label}: ${part} cut-off is the same clock time the previous day`,
            );
          }
          // (b) just before the limit the family may give up, just after it may not, and the list says the same.
          const early = await slotOn(day, "morning");
          const late = await slotOn(day, "afternoon");
          const earlyPlace = await fill(early.duty_id, FAMILY_1);
          const latePlace = await fill(late.duty_id, FAMILY_1);
          await setStart(db, early.duty_id, "24 hours 1 minute");
          await setStart(db, late.duty_id, "23 hours 59 minutes");
          assert.equal(
            await listFlag(day, early.duty_id),
            true,
            `${label}: list flag one minute before the limit`,
          );
          assert.equal(
            await listFlag(day, late.duty_id),
            false,
            `${label}: list flag one minute after the limit`,
          );
          refused(
            await giveUp(latePlace.id, latePlace.version),
            "conflict",
            "SLOT_GIVE_UP_TOO_LATE",
          );
          assert.ok(
            await activePlace(db, late.duty_id),
            `${label}: the late slot stays with the family`,
          );
          const allowed = await giveUp(earlyPlace.id, earlyPlace.version);
          assert.equal(
            allowed.state,
            "success",
            `${label}: one minute before the limit ${JSON.stringify(allowed)}`,
          );
          assert.equal(
            await activePlace(db, early.duty_id),
            undefined,
            `${label}: the early slot is free again`,
          );
        });
      }
    }

    // ---- BR6.3: the reminders cover the intended Hungarian days, once -------------------------------------------

    const alertGroup = async () => {
      const calendar = await callFunction(db, schema, SUPER_ADMIN, "animal_calendar_get($1)", [
        YEAR_1,
      ]);
      const saved = await callFunction(
        db,
        schema,
        SUPER_ADMIN,
        "animal_calendar_save($1, $2, $3, $4, $5, $6)",
        [nextKey("cal"), YEAR_1, "07:30", "16:00", GROUP_1, calendar.version],
      );
      assert.equal(saved.state, "success", JSON.stringify(saved));
    };
    const check = async (fn: string, day: string, time: string) =>
      (await db.query(`select ${schema}.${fn}($1::timestamptz) as r`, [await at(day, time)]))
        .rows[0].r as { created: number; skipped: number; detail: string | null };
    const clearNotices = async () => {
      await db.query("delete from email_deliveries");
      await db.query("delete from notifications");
    };
    const told = async (kind: string) =>
      (
        await db.query(
          "select parent_id, dedupe_key from notifications where kind = $1 and target_ref = $2 order by parent_id",
          [kind, YEAR_1],
        )
      ).rows as { parent_id: string; dedupe_key: string }[];
    const assertOncePerParent = (
      rows: { parent_id: string; dedupe_key: string }[],
      onceKey: string,
      label: string,
    ) => {
      assert.equal(
        new Set(rows.map((row) => row.parent_id)).size,
        rows.length,
        `${label}: one notice per parent`,
      );
      assert.equal(
        rows.every((row) => row.dedupe_key.includes(onceKey)),
        true,
        `${label}: every notice carries the once-key ${onceKey}`,
      );
    };

    for (const season of SEASONS) {
      it(`BR6.3 the empty-slot reminders and the day-before alert run on the right Hungarian day around the ${season} change and are sent once`, async () => {
        const sunday = await changeDay(season);
        await alertGroup();
        const everyone = (
          await db.query(
            "select p.id from parents p join families f on f.id = p.family_id join accounts a on a.id = p.account_id where p.status = 'active' and a.status = 'active' and f.status = 'active' order by p.id",
          )
        ).rows.map((row) => String(row.id));
        // Just after midnight and just before it are where a Hungarian day and a UTC day differ.
        for (const [offset, time] of [-3, -2, -1, 0, 1].flatMap((offset) =>
          ["00:10", "12:00", "23:50"].map((time) => [offset, time] as const),
        )) {
          const today = shift(sunday, offset);
          const label = `BR6.3 ${season} change ${sunday}, check run on ${today} at ${time}`;
          await clearNotices();
          const first = await check("animal_empty_slots_check", today, time);
          // Every day has a weekday among the next three days, and every slot is free, so every family is asked.
          const reminded = await told("animal_empty_slots");
          assert.deepEqual(
            reminded.map((row) => row.parent_id),
            everyone,
            `${label}: every family is reminded`,
          );
          assertOncePerParent(reminded, `animal_empty_slots:${today}`, label);
          // The alert is for the next day only, and there are no slots on a Saturday or a Sunday.
          const alerted = await told("animal_empty_slots_alert");
          if (isoWeekday(shift(today, 1)) <= 5) {
            assert.equal(
              alerted.length > 0,
              true,
              `${label}: the day before a slot, the alert is sent`,
            );
            assert.equal(
              alerted.map((row) => row.parent_id).includes(PARENT_ROW_ADMIN_G1),
              true,
              `${label}: to the alert group's coordinator`,
            );
            assertOncePerParent(alerted, `animal_empty_slots_alert:${today}`, label);
          } else {
            assert.equal(alerted.length, 0, `${label}: no slot tomorrow, so no alert`);
          }
          assert.equal(
            first.created,
            reminded.length + alerted.length,
            `${label}: created count ${JSON.stringify(first)}`,
          );
          const again = await check("animal_empty_slots_check", today, time);
          assert.equal(
            again.created,
            0,
            `${label}: a second run sends none ${JSON.stringify(again)}`,
          );
        }
      });
    }

    /** The first weekday of the first month that is not near a clock change, which has a Saturday or Sunday first. */
    const firstWeekdayAwayFromChanges = (): string => {
      const earliest = Date.now() + 8 * 86_400_000;
      const start = new Date(earliest);
      for (let step = 1; step <= 14; step += 1) {
        const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + step, 1));
        // March and October hold a change; April and November follow within days of one.
        if ([2, 3, 9, 10].includes(month.getUTCMonth())) continue;
        let day = month.toISOString().slice(0, 10);
        while (isoWeekday(day) > 5) day = shift(day, 1);
        return day;
      }
      throw new Error("no month found");
    };

    it("BR6.3 the monthly fair-share check runs on the first weekday of a month away from a clock change and is sent once", async () => {
      const first = firstWeekdayAwayFromChanges();
      const label = `BR6.3 fair share on ${first}`;
      // One family holds six slots, so the others are below their share.
      for (let index = 0; index < 6; index += 1) {
        await fill((await slotAfter(db, 3, "morning", index)).duty_id, FAMILY_1);
      }
      const reminded = await check("animal_fair_share_check", first, "12:00");
      assert.equal(reminded.created > 0, true, `${label}: ${JSON.stringify(reminded)}`);
      const notices = await told("animal_fair_share");
      assert.equal(notices.length, reminded.created, `${label}: one notice per parent asked`);
      const month = first.slice(0, 7);
      assertOncePerParent(notices, `animal_fair_share:${YEAR_1}:${month}`, label);
      const families = (
        await db.query("select family_id from parents where id = any ($1::uuid[])", [
          notices.map((row) => row.parent_id),
        ])
      ).rows.map((row) => String(row.family_id));
      assert.equal(
        families.includes(FAMILY_1),
        false,
        `${label}: the family above its share is not reminded`,
      );
      const rounds = await db.query(
        "select to_char(month, 'YYYY-MM') as month, decided_on::text as decided_on from animal_fair_share_rounds",
      );
      assert.deepEqual(
        rounds.rows,
        [{ month, decided_on: first }],
        `${label}: the round is recorded on that day`,
      );
      const again = await check("animal_fair_share_check", first, "12:00");
      assert.equal(again.created, 0, `${label}: a second run sends none ${JSON.stringify(again)}`);
      assert.equal(
        (await db.query("select 1 from animal_fair_share_rounds")).rowCount,
        1,
        `${label}: one round`,
      );
    });
  });
}
