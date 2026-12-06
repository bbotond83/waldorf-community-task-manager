import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import { DIRECTORY_SCHEMAS, nextKey, openDirectoryDatabase } from "./directory-support.ts";
import {
  caller,
  checklistOf,
  GROUP_EVENT,
  idsOf,
  makeOrganiser,
  seedEventWorld,
  seedSampleChecklist,
} from "./checklist-support.ts";
import { assertClockChange, nextClockChange } from "./relative-dates.ts";
import { ADMIN_G1, PARENT_F1, PARENT_ROW_F2 } from "./working-groups-support.ts";

/**
 * The checklist's dates across both Hungarian clock changes (U5, FR13.1, BR5.1 to BR5.3). The change days are the next
 * spring and autumn Sundays counted from today (relative-dates.ts), never fixed dates, so the file passes on any run
 * date and under the moved clock. For each change the cases cover the day before, the change day and the day after.
 * Every moment is a Budapest local day and clock time turned into an instant by the database's own zone rules, and the
 * daily checks take that moment as their `now`, so nothing depends on the real clock.
 */
const SEASONS = ["spring", "autumn"] as const;
type Season = (typeof SEASONS)[number];
const OFFSETS = [-1, 0, 1] as const;
const LEAD_DAYS = 3;

const shift = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`checklist dates across clock changes in ${schema}`, () => {
    let db: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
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
      await makeOrganiser(db, GROUP_EVENT, PARENT_ROW_F2);
    });

    const call = caller(() => db, schema);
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
    /** The Budapest local day and clock time of an instant, as `YYYY-MM-DD HH24:MI`. */
    const localOf = async (instant: string | Date): Promise<string> =>
      String(
        (
          await db.query(
            "select to_char($1::timestamptz at time zone 'Europe/Budapest', 'YYYY-MM-DD HH24:MI') as t",
            [instant],
          )
        ).rows[0].t,
      );
    const setEvent = async (
      startDay: string,
      startTime: string,
      endDay: string,
      endTime: string,
      extra = "",
    ) =>
      db.query(
        `update events set starts_at = $2::timestamptz, ends_at = $3::timestamptz${extra} where id = $1`,
        [GROUP_EVENT, await at(startDay, startTime), await at(endDay, endTime)],
      );
    const headVersion = async () =>
      (await checklistOf(call, ADMIN_G1, GROUP_EVENT)).item.checklist_version;

    // ---- BR5.1: a task's deadline day against the event's Hungarian end day --------------------------------------

    for (const season of SEASONS) {
      it(`BR5.1 a task deadline is compared with the event's Hungarian end day around the ${season} change`, async () => {
        const sunday = await changeDay(season);
        const section = (await idsOf(db, GROUP_EVENT)).section("Szülők");
        const saveWithDeadline = async (deadline: string) =>
          call(ADMIN_G1, "checklist_task_save($1, $2, $3, $4::jsonb)", [
            nextKey("task"),
            GROUP_EVENT,
            await headVersion(),
            JSON.stringify({ section_id: section, title: `Határidő ${deadline}`, deadline }),
          ]) as Promise<Record<string, unknown>>;
        for (const offset of OFFSETS) {
          // Just after midnight and just before it: the Hungarian end day differs from the UTC day at one of the two.
          for (const endTime of ["00:30", "23:30"]) {
            const endDay = shift(sunday, offset);
            const label = `BR5.1 ${season} change ${sunday}, event ends ${endDay} ${endTime}`;
            await setEvent(shift(endDay, -1), "18:00", endDay, endTime);
            const onEndDay = await saveWithDeadline(endDay);
            assert.equal(
              onEndDay.state,
              "success",
              `${label}: deadline on the end day ${JSON.stringify(onEndDay)}`,
            );
            const stored = await db.query(
              "select deadline::text as d from event_checklist_tasks where id = $1",
              [onEndDay.reference],
            );
            assert.equal(stored.rows[0].d, endDay, `${label}: the deadline is stored as given`);
            const before = await saveWithDeadline(shift(endDay, -1));
            assert.equal(before.state, "success", `${label}: deadline the day before the end day`);
            const after = await saveWithDeadline(shift(endDay, 1));
            assert.deepEqual(
              [after.state, after.field, after.reason],
              ["validation", "deadline", "after_end"],
              `${label}: deadline the day after the end day ${JSON.stringify(after)}`,
            );
          }
        }
      });
    }

    // ---- BR5.2: a chosen time keeps its Hungarian clock time across the change night ------------------------------

    type Chosen = { name: string; day: number; time: string; allowed: boolean };
    const CHOSEN: Chosen[] = [
      { name: "the evening before the change", day: -1, time: "23:30", allowed: true },
      { name: "the early morning of the change day", day: 0, time: "04:00", allowed: true },
      { name: "the morning after the change", day: 1, time: "08:00", allowed: true },
      { name: "exactly the start of the event", day: -1, time: "18:00", allowed: true },
      { name: "exactly the end of the event", day: 1, time: "12:00", allowed: true },
      { name: "one minute before the start", day: -1, time: "17:59", allowed: false },
      { name: "one minute after the end", day: 1, time: "12:01", allowed: false },
    ];
    for (const season of SEASONS) {
      for (const chosen of CHOSEN) {
        it(`BR5.2 a chosen time on an event across the ${season} change: ${chosen.name} is ${chosen.allowed ? "kept at the same Hungarian time" : "outside_event"}`, async () => {
          const sunday = await changeDay(season);
          const label = `BR5.2 ${season} change ${sunday}, ${chosen.name}`;
          await setEvent(shift(sunday, -1), "18:00", shift(sunday, 1), "12:00");
          const task = (await idsOf(db, GROUP_EVENT)).task("Süti sütése");
          const day = shift(sunday, chosen.day);
          const claimed = (await call(PARENT_F1, "checklist_claim($1, $2, null, $3)", [
            nextKey("claim"),
            task,
            await at(day, chosen.time),
          ])) as Record<string, unknown>;
          if (!chosen.allowed) {
            assert.deepEqual(
              [claimed.state, claimed.field, claimed.reason],
              ["validation", "chosen_at", "outside_event"],
              `${label}: ${JSON.stringify(claimed)}`,
            );
            const none = await db.query("select count(*)::int as n from checklist_claims");
            assert.equal(none.rows[0].n, 0, `${label}: nothing is stored`);
            return;
          }
          assert.equal(claimed.state, "success", `${label}: ${JSON.stringify(claimed)}`);
          const stored = await db.query(
            "select chosen_at from checklist_claims where task_id = $1",
            [task],
          );
          assert.equal(
            await localOf(stored.rows[0].chosen_at),
            `${day} ${chosen.time}`,
            `${label}: stored time`,
          );
          const view = await checklistOf(call, ADMIN_G1, GROUP_EVENT);
          const claim = view.item.sections
            .flatMap((section) => section.tasks)
            .find((item) => item.id === task)!.claims[0]!;
          assert.equal(
            await localOf(claim.chosen_at!),
            `${day} ${chosen.time}`,
            `${label}: time as read back`,
          );
          assert.equal(
            claim.outside_event,
            false,
            `${label}: the read does not mark it outside the event`,
          );
        });
      }
    }

    // ---- BR5.3: the dated messages fire on the intended Hungarian day, once ----------------------------------------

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
          [kind, GROUP_EVENT],
        )
      ).rows as { parent_id: string; dedupe_key: string }[];
    const idsFrom = async (sql: string) =>
      (await db.query(sql, [GROUP_EVENT])).rows.map((row) => String(row.id)).sort();
    const members = () =>
      idsFrom(
        `select unnest(${schema}.group_members((select group_id from events where id = $1))) as id`,
      );
    const organisers = () => idsFrom(`select unnest(${schema}.event_organisers($1)) as id`);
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
      it(`BR5.3 the lead-time notice starts on its Hungarian day around the ${season} change and is sent once`, async () => {
        const sunday = await changeDay(season);
        for (const offset of OFFSETS) {
          const first = shift(sunday, offset);
          const label = `BR5.3 lead notice ${season} change ${sunday}, first day ${first}`;
          await clearNotices();
          const startDay = shift(first, LEAD_DAYS);
          await setEvent(startDay, "10:00", startDay, "12:00", `, notice_lead_days = ${LEAD_DAYS}`);
          const early = await check("event_lead_notice_check", shift(first, -1), "23:50");
          assert.equal(
            early.created,
            0,
            `${label}: nothing before the first day ${JSON.stringify(early)}`,
          );
          assert.equal((await told("event_lead_time")).length, 0, `${label}: no notice yet`);
          const due = await check("event_lead_notice_check", first, "00:10");
          const everyone = await members();
          assert.equal(
            due.created,
            everyone.length,
            `${label}: sent just after midnight ${JSON.stringify(due)}`,
          );
          assert.deepEqual(
            (await told("event_lead_time")).map((row) => row.parent_id).sort(),
            everyone,
            `${label}: to every member`,
          );
          assertOncePerParent(
            await told("event_lead_time"),
            `event_lead_time:${GROUP_EVENT}`,
            label,
          );
          const again = await check("event_lead_notice_check", first, "12:00");
          assert.equal(
            again.created,
            0,
            `${label}: a second run sends none ${JSON.stringify(again)}`,
          );
          assert.equal(
            (await told("event_lead_time")).length,
            everyone.length,
            `${label}: still one each`,
          );
        }
      });

      it(`BR5.3 the unclaimed-task alert opens three days before the sign-up deadline around the ${season} change and is sent once`, async () => {
        const sunday = await changeDay(season);
        for (const offset of OFFSETS) {
          const first = shift(sunday, offset);
          const label = `BR5.3 unclaimed alert ${season} change ${sunday}, first window day ${first}`;
          await clearNotices();
          const deadline = shift(first, 3);
          const startDay = shift(deadline, 7);
          await setEvent(startDay, "10:00", startDay, "12:00", `, signup_deadline = '${deadline}'`);
          const early = await check("checklist_unclaimed_check", shift(first, -1), "23:50");
          assert.equal(
            early.created,
            0,
            `${label}: nothing before the window ${JSON.stringify(early)}`,
          );
          const due = await check("checklist_unclaimed_check", first, "00:10");
          const team = await organisers();
          assert.equal(team.length > 0, true, `${label}: the event has organisers`);
          assert.equal(
            due.created,
            team.length,
            `${label}: sent just after midnight ${JSON.stringify(due)}`,
          );
          assert.deepEqual(
            (await told("checklist_unclaimed")).map((row) => row.parent_id).sort(),
            team,
            `${label}: to the organisers`,
          );
          assertOncePerParent(
            await told("checklist_unclaimed"),
            `checklist_unclaimed:${GROUP_EVENT}:${deadline}`,
            label,
          );
          const again = await check("checklist_unclaimed_check", first, "12:00");
          assert.equal(
            again.created,
            0,
            `${label}: a second run sends none ${JSON.stringify(again)}`,
          );
        }
      });

      it(`BR5.3 the unclaimed-task alert still runs on the sign-up deadline day and stops after it around the ${season} change`, async () => {
        const sunday = await changeDay(season);
        for (const offset of OFFSETS) {
          const deadline = shift(sunday, offset);
          const label = `BR5.3 unclaimed alert ${season} change ${sunday}, deadline ${deadline}`;
          await clearNotices();
          const startDay = shift(deadline, 7);
          await setEvent(startDay, "10:00", startDay, "12:00", `, signup_deadline = '${deadline}'`);
          const last = await check("checklist_unclaimed_check", deadline, "23:50");
          const team = await organisers();
          assert.equal(
            last.created,
            team.length,
            `${label}: still sent late on the deadline day ${JSON.stringify(last)}`,
          );
          // The window is over: even with no notice sent before, the first minutes of the next day send none.
          await clearNotices();
          const after = await check("checklist_unclaimed_check", shift(deadline, 1), "00:10");
          assert.equal(
            after.created,
            0,
            `${label}: nothing after the deadline day ${JSON.stringify(after)}`,
          );
        }
      });
    }
  });
}
