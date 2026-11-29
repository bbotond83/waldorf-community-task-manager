import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  createSlots,
  FAMILY_1,
  PARENT_F1,
  PARENT_F2,
  seedAnimalWorld,
  signUp,
  slotAfter,
  SUPER_ADMIN,
  TEACHER_G1,
  YEAR_1,
  type Result,
} from "./animal-support.ts";
import {
  callFunction,
  ORGANIZATION,
  OTHER_ADMIN,
  OUTSIDER,
  SIGNED_OUT,
  uuid,
  YEAR_OTHER,
} from "./directory-support.ts";
import { openDirectoryDatabase } from "./directory-support.ts";
import { asActor, failureOf, root } from "./stack-support.ts";

/**
 * NFR9.5 (migration 20261076): the three animal-care reads choose the school year themselves when no year id is given,
 * the same year the screens used before (`rota_pick_school_year`). Reads only, so "outdated screen", "repeated click"
 * and "two people at once" do not apply (nothing is written). The file uses a worker copy only, so running it never
 * touches the main data. Every year's dates are set relative to today, so no result depends on the day of the run.
 * All data is invented.
 */
const SCHEMA = "worker_3";
const UNKNOWN_ACCOUNT = "bbbbbbbb-0000-4000-8000-0000000000ff";
const LATER_YEAR = uuid(9801);
const UNKNOWN_YEAR = uuid(9899);

type Read = "animal_slots_list" | "animal_fair_share" | "animal_calendar_get";
const CALLS: Record<Read, string> = {
  animal_slots_list: "($1, null, null)",
  animal_fair_share: "($1)",
  animal_calendar_get: "($1)",
};
const READS = Object.keys(CALLS) as Read[];
/** The two reads every member of the community may call; the settings read is a super admin's. */
const COMMUNITY_READS = ["animal_slots_list", "animal_fair_share"] as const;
/** What each answer gains with this migration; everything else must be as 20261068 answered. */
const ADDED: Record<Read, readonly string[]> = {
  animal_slots_list: [],
  animal_fair_share: ["school_year_id"],
  animal_calendar_get: ["school_year_name"],
};

/** A read's definition as 20261068 made it, under another name, so the old and new answers can be compared. */
function definitionBefore(name: Read): string {
  const file = readFileSync(
    `${root}supabase/migrations/20261068_animal_care_and_information.sql`,
    "utf8",
  );
  const start = file.indexOf(`create or replace function ${name}(`);
  const end = file.indexOf("end $$;", start);
  assert.ok(start >= 0 && end > start, name);
  return file
    .slice(start, end + "end $$;".length)
    .replace(`function ${name}(`, `function ${name}_before(`);
}

describe(`animal reads that pick the school year in ${SCHEMA}`, () => {
  let db: pg.Client;
  before(async () => {
    db = await openDirectoryDatabase(SCHEMA);
  });
  after(async () => {
    await db?.end();
  });

  /** Moves a year around today, as the schema owner: `from` and `to` are days relative to today. */
  const dates = (year: string, from: number, to: number) =>
    db.query(
      `update school_years
          set starts_on = d.today + $2::integer, ends_on = d.today + $3::integer, changeover_date = d.today + $3::integer
         from (select (now() at time zone 'Europe/Budapest')::date as today) d
        where id = $1`,
      [year, from, to],
    );

  const addYear = async (from: number, to: number) => {
    await db.query(
      "insert into school_years (id, organization_id, name, starts_on, ends_on) values ($1, $2, 'Későbbi próbaév', current_date, current_date + 1)",
      [LATER_YEAR, ORGANIZATION],
    );
    await dates(LATER_YEAR, from, to);
  };

  const archiveEveryYear = () =>
    db.query("update school_years set status = 'archived' where organization_id = $1", [
      ORGANIZATION,
    ]);

  beforeEach(async () => {
    await seedAnimalWorld(db, SCHEMA, { slots: false });
    await dates(YEAR_1, -40, 80);
    await createSlots(db, SCHEMA);
    const slot = await slotAfter(db, 3);
    assert.equal((await signUp(db, SCHEMA, PARENT_F1, slot.duty_id)).state, "success");
  });

  const read = (account: string, name: Read, year: string | null = null): Promise<Result> =>
    callFunction(db, SCHEMA, account, `${name}${CALLS[name]}`, [year]);

  /** The year each of the three reads answers about when no id is given. */
  const picked = async () => {
    const answers = await Promise.resolve([
      await read(PARENT_F1, "animal_slots_list"),
      await read(PARENT_F1, "animal_fair_share"),
      await read(SUPER_ADMIN, "animal_calendar_get"),
    ]);
    for (const answer of answers) assert.equal(answer.state, "success", JSON.stringify(answer));
    return answers.map((answer) => answer.school_year_id);
  };

  it("picks the year containing today, also when a later year is prepared (allowed)", async () => {
    await addYear(200, 400);
    assert.deepEqual(await picked(), [YEAR_1, YEAR_1, YEAR_1]);
    const slots = await read(PARENT_F2, "animal_slots_list");
    assert.ok((slots.slots as unknown[]).length > 0);
    const share = await read(PARENT_F1, "animal_fair_share");
    assert.equal((share.mine as { count: number }).count, 1);
    const calendar = await read(SUPER_ADMIN, "animal_calendar_get");
    assert.deepEqual(
      [calendar.school_year_name, calendar.exists, Number(calendar.slot_count) > 0],
      ["2026/2027", true, true],
    );
    for (const name of COMMUNITY_READS) {
      assert.equal((await read(TEACHER_G1, name)).school_year_id, YEAR_1, name);
    }
  });

  it("picks the next year when none contains today, else the latest, and passes over an archived one", async () => {
    await dates(YEAR_1, -400, -100);
    await addYear(30, 200);
    assert.deepEqual(await picked(), [LATER_YEAR, LATER_YEAR, LATER_YEAR]);
    assert.equal(
      (await read(SUPER_ADMIN, "animal_calendar_get")).school_year_name,
      "Későbbi próbaév",
    );
    await dates(LATER_YEAR, -900, -500);
    assert.deepEqual(await picked(), [YEAR_1, YEAR_1, YEAR_1]);
    await db.query("update school_years set status = 'archived' where id = $1", [YEAR_1]);
    assert.deepEqual(await picked(), [LATER_YEAR, LATER_YEAR, LATER_YEAR]);
  });

  it("answers success and says there is no year when the community has none", async () => {
    await archiveEveryYear();
    for (const account of [PARENT_F1, TEACHER_G1, SUPER_ADMIN]) {
      const slots = await read(account, "animal_slots_list");
      assert.deepEqual(
        [slots.state, slots.school_year_id, slots.slots, slots.info_links_morning],
        ["success", null, [], []],
      );
      assert.deepEqual(slots.info_links_afternoon, []);
      const share = await read(account, "animal_fair_share");
      assert.deepEqual(
        [share.state, share.school_year_id, share.average, share.mine, share.families],
        ["success", null, 0, null, []],
      );
    }
    const calendar = await read(SUPER_ADMIN, "animal_calendar_get");
    assert.deepEqual(calendar, {
      state: "success",
      reference: null,
      code: null,
      school_year_id: null,
      school_year_name: null,
    });
    // The week limit is checked before the year, with or without one.
    const wide = await callFunction(db, SCHEMA, PARENT_F1, "animal_slots_list(null, null, 9)", []);
    assert.deepEqual([wide.state, wide.code], ["validation", "request_invalid"]);
  });

  it("refuses the same callers with no id as with one, with a year and without (refused)", async () => {
    const check = async (label: string) => {
      for (const name of READS) {
        const signedOut = await read(SIGNED_OUT, name);
        assert.deepEqual(
          [signedOut.state, signedOut.code],
          ["denied", "session_inactive"],
          `${label} ${name} signed out`,
        );
        for (const account of [OUTSIDER, UNKNOWN_ACCOUNT]) {
          assert.equal((await read(account, name)).state, "denied", `${label} ${name} ${account}`);
        }
        const anonymous = await failureOf(() =>
          asActor(db, SCHEMA, { role: "anon" }, () =>
            db.query(`select ${name}${CALLS[name]}`, [null]),
          ),
        );
        assert.equal(anonymous?.code, "42501", `${label} ${name} anon`);
      }
      for (const account of [PARENT_F1, TEACHER_G1, ADMIN_G1]) {
        const refusedRead = await read(account, "animal_calendar_get");
        assert.deepEqual(
          [refusedRead.state, refusedRead.code, refusedRead.school_year_id],
          ["denied", "authorization_denied", undefined],
          `${label} settings ${account}`,
        );
      }
    };
    await check("with a year:");
    await archiveEveryYear();
    await check("with no year:");
  });

  it("never gives another community's caller this community's year (out of reach)", async () => {
    for (const name of READS) {
      assert.equal((await read(OTHER_ADMIN, name, YEAR_1)).state, "denied", name);
      const own = await read(OTHER_ADMIN, name);
      assert.deepEqual([own.state, own.school_year_id], ["success", YEAR_OTHER], name);
      assert.ok(!JSON.stringify(own).includes(FAMILY_1), name);
      assert.ok(!JSON.stringify(own).includes("Hatodik család"), name);
    }
    assert.deepEqual((await read(OTHER_ADMIN, "animal_slots_list")).slots, []);
    // And this community's reads never fall back to the other community's year.
    await archiveEveryYear();
    for (const name of COMMUNITY_READS) {
      assert.equal((await read(PARENT_F1, name)).school_year_id, null, name);
    }
  });

  it("answers a given id as before, apart from the added year fields, and the same with no id", async () => {
    try {
      for (const name of READS) {
        await db.query(definitionBefore(name));
      }
      await db.query(
        "grant execute on function animal_slots_list_before(uuid, date, integer), animal_fair_share_before(uuid), animal_calendar_get_before(uuid) to authenticated",
      );
      await addYear(200, 400);
      for (const name of READS) {
        const accounts =
          name === "animal_calendar_get"
            ? [SUPER_ADMIN, PARENT_F1, ADMIN_G1, SIGNED_OUT, OTHER_ADMIN]
            : [SUPER_ADMIN, PARENT_F1, PARENT_F2, TEACHER_G1, OUTSIDER, SIGNED_OUT, OTHER_ADMIN];
        for (const account of accounts) {
          for (const year of [YEAR_1, LATER_YEAR, YEAR_OTHER, UNKNOWN_YEAR]) {
            const label = `${name} ${account} ${year}`;
            const now = await read(account, name, year);
            const earlier = await callFunction(
              db,
              SCHEMA,
              account,
              `${name}_before${CALLS[name]}`,
              [year],
            );
            const kept: Record<string, unknown> = { ...now };
            if (now.state === "success") {
              for (const field of ADDED[name]) {
                assert.ok(field in kept, `${label} ${field}`);
                delete kept[field];
              }
            }
            assert.deepEqual(kept, earlier, label);
          }
        }
        const account = name === "animal_calendar_get" ? SUPER_ADMIN : PARENT_F1;
        assert.deepEqual(await read(account, name), await read(account, name, YEAR_1), name);
      }
    } finally {
      await db.query(
        "drop function if exists animal_slots_list_before(uuid, date, integer), animal_fair_share_before(uuid), animal_calendar_get_before(uuid)",
      );
    }
  });

  it("keeps the rights of the three reads and adds no second version of them", async () => {
    const rows = (
      await db.query(
        `select p.proname as name,
                has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
                has_function_privilege('anon', p.oid, 'execute') as anonymous,
                has_function_privilege('service_role', p.oid, 'execute') as service,
                p.prosecdef as definer, p.provolatile as volatility
           from pg_proc p
          where p.pronamespace = $1::regnamespace and p.proname = any($2)
          order by p.proname`,
        [SCHEMA, READS],
      )
    ).rows;
    assert.deepEqual(
      rows.map((r) => [r.name, r.signed_in, r.anonymous, r.service, r.definer, r.volatility]),
      [...READS].sort().map((name) => [name, true, false, false, true, "s"]),
    );
  });
});
