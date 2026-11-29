import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import { buildSeedPlan, seedId, type SeedPlan } from "../../scripts/db/seed/index.ts";
import { runCheck, sundayNoon, type Result } from "./animal-support.ts";
import { callFunction, nextKey } from "./directory-support.ts";
import {
  ensureAccount,
  lockSchemas,
  openDatabase,
  prepareSchema,
  report,
  useSchema,
} from "./stack-support.ts";
import { prepareSwapTimingYear, schoolYearState } from "./swaps-timing-year.ts";

/**
 * The speed limits of animal care and the information page (NFR9.2 to NFR9.4) on the large seed, in a worker copy only.
 * Where a call can be repeated there is one warm-up and then five measured runs, and every measured run must stay under
 * the limit; the median and worst are reported. Set-up and undo are not timed. A call that can only do its work once
 * (creating a year's slots from none, the first run of a daily check) gets a fresh set-up before every run, so it too is
 * run once to warm up and five times measured. Every run asserts what the call did, so a call that did nothing cannot
 * pass. The seeded school year is moved in this copy so that it is running on any day. All data is invented.
 */

/** NFR9.2: signing up, giving up, saving a section and saving the calendar. */
const COMMAND_LIMIT_MS = 2000;
/** NFR9.3: creating a whole year's slots from none, again with nothing to add, and moving every coming slot. */
const CREATE_LIMIT_MS = 10_000;
const CREATE_AGAIN_LIMIT_MS = 2000;
const MOVE_LIMIT_MS = 5000;
/** NFR9.4: each run of each daily check. */
const DAILY_CHECK_LIMIT_MS = 5000;
const RUNS = 5;
const SCHEMA = "worker_1";
/** A section "of a few thousand characters" (the performance requirements' size). */
const SECTION_TEXT_CHARACTERS = 5000;
const CARE_GROUP_NAME = "Állatgondozás";
const TIMES = [
  { morning: "07:30", afternoon: "16:00" },
  { morning: "07:45", afternoon: "16:15" },
] as const;

/** Invented section text with the marks the editor allows: paragraphs, bold, both kinds of list and links. */
function sectionText(variant: number): string {
  let text = `**Próbaszöveg ${variant}.** Kitalált tudnivalók az időméréshez.`;
  for (let part = 1; text.length < SECTION_TEXT_CHARACTERS; part += 1) {
    text += `\n\n**${part}. rész:** friss víz és takarmány minden alkalommal, utána az ajtók ellenőrzése. [Információ](/informacio#morning)\n\n- az itatók elmosása\n- a [kitalált leírás](https://example.test/leiras/${part}) átolvasása\n\n1. kinyitás\n2. bezárás`;
  }
  return text;
}

describe(`animal care timings on the large seed in ${SCHEMA}`, () => {
  let db: pg.Client;
  let plan: SeedPlan;
  let superAdmin = "";
  let yearId = "";
  let careGroup = "";
  let otherGroup = "";
  /** The first parent of family 5, whom the seed makes the coordinator of the Állatgondozás group. */
  let coordinator = { account: "", parent: "" };
  let yearSlots = 0;

  before(async () => {
    db = await openDatabase();
    await lockSchemas(db, [SCHEMA]);
    await prepareSchema(db, SCHEMA);
    await seedSchema(
      { ...defaultSeedDeps(), log: () => undefined },
      { schema: SCHEMA, size: "large" },
    );
    await useSchema(db, SCHEMA);
    await prepareSwapTimingYear(db, report);
    plan = buildSeedPlan(SCHEMA, "large");
    // The seeded accounts get a sign-in session, so the functions can be called as them.
    for (const account of plan.accounts) {
      await ensureAccount(db, {
        id: account.id,
        organization: plan.organization.id,
        email: account.email,
      });
    }
    superAdmin = plan.accounts.find((account) => account.role === "super_admin")!.id;
    yearId = plan.schoolYear.id;
    const groups = (
      await db.query(
        "select id, name from groups where school_year_id = $1 and status = 'active' order by name",
        [yearId],
      )
    ).rows as { id: string; name: string }[];
    careGroup = groups.find((group) => group.name === CARE_GROUP_NAME)!.id;
    otherGroup = groups.find((group) => group.name !== CARE_GROUP_NAME)!.id;
    coordinator = {
      account: plan.accounts.find((account) => account.tag === "parent-5")!.id,
      parent: seedId(SCHEMA, "parent:5:1"),
    };
    await db.query("analyze");
    yearSlots = await count("select count(*) from animal_slots");
  });
  after(async () => {
    await db?.end();
  });

  const fn = (account: string, sql: string, values: unknown[] = []) =>
    callFunction(db, SCHEMA, account, sql, values);

  const count = async (sql: string, values: unknown[] = []) =>
    Number((await db.query(sql, values)).rows[0].count);

  const succeeded = (result: Result) => {
    assert.equal(result.state, "success", JSON.stringify(result));
    return result;
  };

  const noticeCount = (kinds: readonly string[]) =>
    count("select count(*) from notifications where kind = any($1)", [kinds]);

  const removeNotices = async (kinds: readonly string[]) => {
    await db.query("delete from email_deliveries where kind = any($1)", [kinds]);
    await db.query("delete from notifications where kind = any($1)", [kinds]);
  };

  const timedCall = async <Done>(work: () => Promise<Done>) => {
    const started = performance.now();
    const done = await work();
    return { done, elapsed: performance.now() - started };
  };

  /** Reports the median and worst of the measured runs and fails when the worst one reaches the limit. */
  const judge = (label: string, times: number[], limit: number) => {
    assert.equal(times.length, RUNS);
    const sorted = [...times].sort((a, b) => a - b);
    const median = sorted[Math.floor(RUNS / 2)]!;
    const worst = sorted[RUNS - 1]!;
    report(
      `${label} on the large seed in ${SCHEMA}: median ${median.toFixed(1)} ms, worst ${worst.toFixed(1)} ms (${RUNS} measured runs after one warm-up, each must be under ${limit} ms)`,
    );
    assert.ok(worst < limit, `${label}: ${worst.toFixed(0)} ms`);
  };

  /**
   * One warm-up and five measured runs. `prepare` and `undo` are outside the clock; `act` is the one call that is timed
   * and `check` looks at what it did.
   */
  async function measure<Prepared, Done>(
    label: string,
    limit: number,
    steps: {
      prepare: () => Promise<Prepared>;
      act: (prepared: Prepared) => Promise<Done>;
      check: (done: Done, prepared: Prepared) => Promise<void>;
      undo: (prepared: Prepared) => Promise<unknown>;
    },
  ): Promise<void> {
    const times: number[] = [];
    for (let run = 0; run <= RUNS; run += 1) {
      const prepared = await steps.prepare();
      const { done, elapsed } = await timedCall(() => steps.act(prepared));
      await steps.check(done, prepared);
      await steps.undo(prepared);
      if (run > 0) times.push(elapsed);
    }
    judge(label, times, limit);
  }

  const nothing = async () => undefined;

  /** A free slot at least three days ahead (so it can still be given up) and a family that may hold it. */
  async function freeSlot() {
    const row = (
      await db.query(
        `select t.id as duty, p.account_id as account, p.family_id as family
           from animal_slots s
           join animal_calendars c on c.id = s.calendar_id and c.school_year_id = $1
           join tasks t on t.id = s.duty_id and t.status = 'open'
           join parents p on p.account_id is not null and p.status = 'active'
           join accounts a on a.id = p.account_id and a.status = 'active'
           join app_role_grants g on g.subject_id = p.account_id and g.role = 'parent' and g.revoked_at is null
          where s.slot_date >= school_today() + 3
            and not exists (select 1 from assignments x where x.task_id = t.id and x.status <> 'removed')
            and (family_may_hold_duty(p.family_id, s.slot_date)->>'allowed')::boolean
          order by s.slot_date, s.part, p.family_id
          limit 1`,
        [yearId],
      )
    ).rows[0] as { duty: string; account: string; family: string } | undefined;
    assert.ok(row, "the large seed has no free slot ahead");
    return row;
  }

  const dutyVersion = async (duty: string) =>
    Number((await db.query("select version from tasks where id = $1", [duty])).rows[0].version);

  const places = async (duty: string) =>
    (
      await db.query(
        "select id, family_id, version from assignments where task_id = $1 and status <> 'removed'",
        [duty],
      )
    ).rows as { id: string; family_id: string; version: number }[];

  const signUp = (account: string, duty: string, version: number) =>
    fn(account, "duty_sign_up($1, $2, $3)", [nextKey("su"), duty, version]);

  const giveUp = (account: string, place: { id: string; version: number }) =>
    fn(account, "slot_give_up($1, $2, $3)", [nextKey("gu"), place.id, place.version]);

  const calendar = async () =>
    (
      await db.query(
        `select id, version, care_group_id, to_char(morning_start, 'HH24:MI') as morning,
                to_char(afternoon_start, 'HH24:MI') as afternoon
           from animal_calendars where school_year_id = $1`,
        [yearId],
      )
    ).rows[0] as {
      id: string;
      version: number;
      care_group_id: string | null;
      morning: string;
      afternoon: string;
    };

  const saveCalendar = (
    times: { morning: string; afternoon: string },
    group: string,
    version: number,
  ) =>
    fn(superAdmin, "animal_calendar_save($1, $2, $3, $4, $5, $6)", [
      nextKey("cal"),
      yearId,
      times.morning,
      times.afternoon,
      group,
      version,
    ]);

  /** The start of every slot of the moved year, split into those after today and the others. */
  const slotStarts = async (coming: boolean) =>
    (
      await db.query(
        `select s.part, to_char(t.starts_at at time zone 'Europe/Budapest', 'HH24:MI') as start, t.starts_at::text as at
           from animal_slots s join tasks t on t.id = s.duty_id
           join animal_calendars c on c.id = s.calendar_id and c.school_year_id = $1
          where (s.slot_date > school_today()) = $2
          order by s.slot_date, s.part`,
        [yearId, coming],
      )
    ).rows as { part: "morning" | "afternoon"; start: string; at: string }[];

  it("holds a running school year of slots, about 60 in 100 held", async () => {
    assert.ok((await schoolYearState(db)).containsToday);
    const weekdays = await count(
      `select count(*) from school_weeks($1) w cross join generate_series(0, 4) o(n)
        cross join school_years y
        where y.id = $1 and w.week_start + o.n between y.starts_on and y.ends_on`,
      [yearId],
    );
    assert.equal(yearSlots, weekdays * 2, "a morning and an afternoon slot on every weekday");
    const held = await count(
      "select count(*) from animal_slots s join assignments a on a.task_id = s.duty_id and a.status <> 'removed'",
    );
    assert.ok(held / yearSlots > 0.5 && held / yearSlots < 0.7, `${held} of ${yearSlots} held`);
    const sections = (
      await db.query(
        "select key, char_length(body)::int as characters from info_sections order by position",
      )
    ).rows as { key: string; characters: number }[];
    assert.equal(sections.length, 6);
    report(
      `large seed in ${SCHEMA}: ${yearSlots} animal slots (${held} held, ${(await slotStarts(true)).length} after today), ${plan.families.length} families, ${sections.length} sections (characters: ${sections.map((s) => `${s.key} ${s.characters}`).join(", ")})`,
    );
  });

  it("signs up for a slot under the limit (NFR9.2)", async () => {
    await measure("sign up for a slot", COMMAND_LIMIT_MS, {
      prepare: async () => {
        const slot = await freeSlot();
        return { ...slot, version: await dutyVersion(slot.duty) };
      },
      act: ({ account, duty, version }) => signUp(account, duty, version),
      check: async (result, { duty, family }) => {
        succeeded(result);
        assert.deepEqual(
          (await places(duty)).map((place) => place.family_id),
          [family],
        );
      },
      undo: async ({ account, duty }) => {
        succeeded(await giveUp(account, (await places(duty))[0]!));
      },
    });
  });

  it("gives up a slot under the limit (NFR9.2)", async () => {
    await measure("give up a slot", COMMAND_LIMIT_MS, {
      prepare: async () => {
        const slot = await freeSlot();
        succeeded(await signUp(slot.account, slot.duty, await dutyVersion(slot.duty)));
        return { ...slot, place: (await places(slot.duty))[0]! };
      },
      act: ({ account, place }) => giveUp(account, place),
      check: async (result, { duty }) => {
        succeeded(result);
        assert.deepEqual(await places(duty), []);
      },
      undo: nothing,
    });
  });

  it("saves a section with text of realistic length under the limit (NFR9.2)", async () => {
    let variant = 0;
    await measure("save a section (coordinator, text)", COMMAND_LIMIT_MS, {
      prepare: async () => {
        const section = (
          await db.query(
            "select id, title, owning_group_name as owner, season_months as months, position, version from info_sections where key = 'animal-feeding'",
          )
        ).rows[0] as {
          id: string;
          title: string;
          owner: string;
          months: number[] | null;
          position: number;
          version: number;
        };
        assert.equal(section.owner, CARE_GROUP_NAME);
        variant += 1;
        return { section, body: sectionText(variant) };
      },
      act: ({ section, body }) =>
        fn(coordinator.account, "info_section_update($1, $2, $3, $4, $5, $6, $7, $8)", [
          nextKey("info"),
          section.id,
          section.title,
          body,
          section.owner,
          section.months,
          section.position,
          section.version,
        ]),
      check: async (result, { section, body }) => {
        succeeded(result);
        const saved = (
          await db.query("select body, version from info_sections where id = $1", [section.id])
        ).rows[0];
        assert.deepEqual([saved.body, saved.version], [body, section.version + 1]);
      },
      undo: nothing,
    });
    report(`saved section text: ${sectionText(variant).length} characters`);
  });

  it("saves the calendar under the limit (NFR9.2)", async () => {
    await measure("save the calendar (alert group changed, times kept)", COMMAND_LIMIT_MS, {
      prepare: async () => {
        const saved = await calendar();
        return {
          saved,
          group: saved.care_group_id === careGroup ? otherGroup : careGroup,
          starts: await slotStarts(true),
        };
      },
      act: ({ saved, group }) => saveCalendar(saved, group, saved.version),
      check: async (result, { saved, group, starts }) => {
        succeeded(result);
        const now = await calendar();
        assert.deepEqual([now.care_group_id, now.version], [group, saved.version + 1]);
        assert.deepEqual(await slotStarts(true), starts, "no slot moved");
      },
      undo: nothing,
    });
  });

  it("creates a whole year's slots from none under the limit (NFR9.3)", async () => {
    // Each run gets its own invented year, as long as the seeded one, a whole number of weeks later.
    let invented = 0;
    await measure(`create a year's ${yearSlots} slots from none`, CREATE_LIMIT_MS, {
      prepare: async () => {
        invented += 1;
        const made = await db.query(
          `insert into school_years (organization_id, name, starts_on, ends_on)
           select organization_id, 'Próbaév ' || $2::integer, starts_on + 364 * $2::integer, ends_on + 364 * $2::integer
             from school_years where id = $1
           returning id`,
          [yearId, invented],
        );
        const year = String(made.rows[0].id);
        assert.equal(
          await count("select count(*) from animal_calendars where school_year_id = $1", [year]),
          0,
        );
        return year;
      },
      act: (year) => fn(superAdmin, "animal_slots_create($1, $2)", [nextKey("slots"), year]),
      check: async (result, year) => {
        succeeded(result);
        assert.equal((result as unknown as { added: number }).added, yearSlots);
        assert.equal(
          await count(
            `select count(*) from animal_slots s join animal_calendars c on c.id = s.calendar_id
              join tasks t on t.id = s.duty_id where c.school_year_id = $1`,
            [year],
          ),
          yearSlots,
        );
      },
      undo: async (year) => {
        const duties = (
          await db.query(
            `delete from animal_slots s using animal_calendars c
              where c.id = s.calendar_id and c.school_year_id = $1 returning s.duty_id`,
            [year],
          )
        ).rows.map((row) => String(row.duty_id));
        await db.query("delete from tasks where id = any($1)", [duties]);
        await db.query("delete from animal_calendars where school_year_id = $1", [year]);
        await db.query("delete from school_years where id = $1", [year]);
        assert.equal(await count("select count(*) from animal_slots"), yearSlots);
      },
    });
  });

  it("creates nothing the second time under the limit (NFR9.3)", async () => {
    await measure("create the year's slots again (nothing to add)", CREATE_AGAIN_LIMIT_MS, {
      prepare: nothing,
      act: () => fn(superAdmin, "animal_slots_create($1, $2)", [nextKey("slots"), yearId]),
      check: async (result) => {
        succeeded(result);
        assert.equal((result as unknown as { added: number }).added, 0);
        assert.equal(await count("select count(*) from animal_slots"), yearSlots);
      },
      undo: nothing,
    });
  });

  it("moves every coming slot with a start-time change under the limit (NFR9.3)", async () => {
    const kind = ["animal_slot_time_changed"];
    const coming = (await slotStarts(true)).length;
    assert.ok(coming > 0, "the year has coming slots");
    let notices = 0;
    await measure(`move all ${coming} coming slot times`, MOVE_LIMIT_MS, {
      prepare: async () => {
        await removeNotices(kind);
        const saved = await calendar();
        const times = saved.morning === TIMES[0].morning ? TIMES[1] : TIMES[0];
        const before = await slotStarts(true);
        assert.ok(
          before.every((slot) => slot.start !== times[slot.part]),
          "every coming slot has to move",
        );
        return { saved, times, kept: await slotStarts(false) };
      },
      act: ({ saved, times }) => saveCalendar(times, saved.care_group_id!, saved.version),
      check: async (result, { times, kept }) => {
        succeeded(result);
        const moved = await slotStarts(true);
        assert.equal(moved.length, coming);
        assert.ok(moved.every((slot) => slot.start === times[slot.part]));
        assert.deepEqual(await slotStarts(false), kept, "today's and past slots keep their times");
        notices = await noticeCount(kind);
        assert.ok(notices > 0, "the holding families are told");
      },
      undo: () => removeNotices(kind),
    });
    report(`start-time change: ${coming} coming slots moved, ${notices} notices in each run`);
  });

  /**
   * One run of a daily check and a second run of the same moment, measured five times after one warm-up. What the first
   * run wrote is removed after each pair, so every first run does the same work on a fresh set-up.
   */
  async function measureCheck(
    label: string,
    check: string,
    moment: string,
    kinds: readonly string[],
    verify: () => Promise<string>,
    reset: () => Promise<unknown>,
  ): Promise<void> {
    const first: number[] = [];
    const second: number[] = [];
    let did = "";
    await removeNotices(kinds);
    await reset();
    for (let run = 0; run <= RUNS; run += 1) {
      const one = await timedCall(() => runCheck(db, SCHEMA, check, moment));
      const made = await noticeCount(kinds);
      assert.ok(one.done.created > 0, JSON.stringify(one.done));
      assert.equal(made, one.done.created);
      assert.equal(one.done.detail, null, JSON.stringify(one.done));
      did = await verify();
      const two = await timedCall(() => runCheck(db, SCHEMA, check, moment));
      assert.deepEqual([two.done.created, two.done.detail], [0, null], JSON.stringify(two.done));
      assert.equal(await noticeCount(kinds), made, "the second run makes no notice");
      await removeNotices(kinds);
      await reset();
      if (run > 0) {
        first.push(one.elapsed);
        second.push(two.elapsed);
      }
    }
    report(`${label}: ${did}; the second run of the same day made 0`);
    judge(`${label}, first run`, first, DAILY_CHECK_LIMIT_MS);
    judge(`${label}, second run of the same day`, second, DAILY_CHECK_LIMIT_MS);
  }

  it("runs the daily empty-slot check and its second run under the limit (NFR9.4)", async () => {
    // The seed names no alert group: the calendar is given the Állatgondozás group, so its coordinator is alerted.
    const saved = await calendar();
    succeeded(await saveCalendar(saved, careGroup, saved.version));
    const { moment, monday } = await sundayNoon(db);
    // Which seeded slots are held depends on how far the year was moved, so the next morning's slot is freed here.
    await db.query(
      `delete from assignments a using animal_slots s
        where s.duty_id = a.task_id and s.slot_date = $1 and s.part = 'morning'`,
      [monday],
    );
    await db.query("analyze");
    const kinds = ["animal_empty_slots", "animal_empty_slots_alert"];
    await measureCheck(
      "daily empty-slot check",
      "animal_empty_slots_check",
      moment,
      kinds,
      async () => {
        const family = await noticeCount(["animal_empty_slots"]);
        const alerts = await noticeCount(["animal_empty_slots_alert"]);
        assert.ok(family > 0 && alerts > 0, `${family} family notices, ${alerts} alerts`);
        assert.equal(
          await count(
            "select count(*) from notifications where kind = 'animal_empty_slots_alert' and parent_id = $1",
            [coordinator.parent],
          ),
          1,
        );
        return `${family} empty-slot notices to parents and ${alerts} day-before alert(s) in the first run`;
      },
      nothing,
    );
  });

  it("runs the monthly fair-share check on a first weekday and its second run under the limit (NFR9.4)", async () => {
    // The first weekday of next month: inside the moved school year on any day.
    const day = String(
      (
        await db.query(
          `with m as (select (date_trunc('month', school_today()::timestamp) + interval '1 month')::date as first)
           select to_char(first + case extract(isodow from first) when 6 then 2 when 7 then 1 else 0 end, 'YYYY-MM-DD') as d
             from m`,
        )
      ).rows[0].d,
    );
    assert.ok(
      await count(
        "select count(*) from school_weeks($1) w where $2::date between w.week_start and w.week_start + 6",
        [yearId, day],
      ),
      `${day} is in a week of the year`,
    );
    await measureCheck(
      `monthly fair-share check on ${day}`,
      "animal_fair_share_check",
      `${day}T12:00:00+01:00`,
      ["animal_fair_share"],
      async () => {
        const rounds = (
          await db.query(
            "select families_reminded, to_char(decided_on, 'YYYY-MM-DD') as day from animal_fair_share_rounds",
          )
        ).rows as { families_reminded: number; day: string }[];
        assert.equal(rounds.length, 1);
        assert.equal(rounds[0]!.day, day);
        assert.ok(rounds[0]!.families_reminded > 0);
        return `${rounds[0]!.families_reminded} families reminded, ${await noticeCount(["animal_fair_share"])} notices in the first run`;
      },
      () => db.query("delete from animal_fair_share_rounds"),
    );
  });
});
