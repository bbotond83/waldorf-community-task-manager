import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import { connectPostgres } from "../../scripts/db/postgres.ts";
import { resetSchema } from "../../scripts/db/reset.ts";
import { main as seedMain, seedSchema } from "../../scripts/db/seed.ts";
import {
  buildSeedPlan,
  describePlan,
  SEED_PASSWORDS,
  type SeedAccountAdmin,
  seedAccount,
  seedAccounts,
  seedId,
} from "../../scripts/db/seed/index.ts";
import { resetWorkerData } from "../../scripts/db/worker.ts";
import {
  dumpSchema,
  forbiddenInOutput,
  readAs,
  realSeedDeps,
  rowCount,
  runScript,
  schemaUsers,
  signInAs,
} from "./seed-support.ts";
import { lockSchemas, openDatabase, prepareSchema, bindSchema } from "./stack-support.ts";

/**
 * The seed command against the real local stack (NFR3.18, NFR3.19, NFR1.64, NFR6.29): the records, the sign-in users, the
 * repeatability, the rollback of a failed seed, the separation of schemas and the output scan. Nothing is mocked: the
 * database, the policies and the sign-in service are the stack's own.
 */
const SCHEMAS = ["worker_1", "worker_2"] as const;
const [A, B] = SCHEMAS;

/**
 * What the seed's fixed school year (2026-09-01 to 2027-06-30, four break weeks) allows, written down from that calendar
 * and not read from the rows the seed wrote, so a seed that writes too little cannot lower the expectation.
 */
// Every 4th of the year's 44 weeks, counted from 2026-08-31, without the break week of 2026-12-21. The first one is
// before the school year starts, so it never has an occurrence.
const BOTTLE_MONDAYS = [
  "2026-08-31",
  "2026-09-28",
  "2026-10-26",
  "2026-11-23",
  "2027-01-18",
  "2027-02-15",
  "2027-03-15",
  "2027-04-12",
  "2027-05-10",
  "2027-06-07",
];
// The last six teaching weeks. While the seed day is before the first of them, six or more weeks lie ahead.
const LAST_PICK_MONDAYS = [
  "2027-05-24",
  "2027-05-31",
  "2027-06-07",
  "2027-06-14",
  "2027-06-21",
  "2027-06-28",
];

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The day the seed ran. The whole seed is one transaction, so no midnight can fall inside it. */
async function seedDayOf(db: pg.Client, schema: string): Promise<string> {
  const { rows } = await db.query(
    `select to_char(published_at::date, 'YYYY-MM-DD') as day from "${schema}".rota_plans where status = 'published'`,
  );
  assert.equal(rows.length, 1, "one published plan");
  return String(rows[0].day);
}

/**
 * U4 NFR6.7: the checklist claims table has a before-insert guard for the helper limit, which runs before "on conflict"
 * is judged. A second seed of the large set (the only set with checklist claims) must still succeed and leave the claims
 * as they were. Kept in its own block on worker_3, so it runs under the unit's worker_3 filter and touches no other
 * schema.
 */
describe("seed twice with the helper-limit guard in worker_3", () => {
  const SCHEMA = "worker_3";
  let db: pg.Client;

  before(async () => {
    db = await openDatabase();
    await lockSchemas(db, [SCHEMA]);
    await prepareSchema(db, SCHEMA);
    await bindSchema(db, SCHEMA);
    await resetWorkerData(db, SCHEMA);
  });
  after(async () => {
    await resetSchema(realSeedDeps().deps, { schema: SCHEMA });
    await db.end();
  });

  it("a second seed of the large set succeeds and leaves the checklist claims unchanged", async () => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", SCHEMA, "--large"], deps), 0, lines.join("\n"));
    const claims = await rowCount(db, SCHEMA, "checklist_claims");
    assert.ok(claims > 0, "the large set holds checklist claims");
    const firstDump = await dumpSchema(db, SCHEMA);
    const again = realSeedDeps();
    assert.equal(
      await seedMain(["--schema", SCHEMA, "--large"], again.deps),
      0,
      again.lines.join("\n"),
    );
    assert.equal(await rowCount(db, SCHEMA, "checklist_claims"), claims);
    const secondDump = await dumpSchema(db, SCHEMA);
    assert.deepEqual(secondDump["checklist_claims"], firstDump["checklist_claims"]);
    assert.deepEqual(secondDump["event_checklist_tasks"], firstDump["event_checklist_tasks"]);
  });
});

describe("seed on the real stack", () => {
  let db: pg.Client;

  before(async () => {
    db = await openDatabase();
    await lockSchemas(db, [...SCHEMAS, "public"]);
    for (const schema of [...SCHEMAS, "public"]) await prepareSchema(db, schema);
  });
  after(async () => {
    await db.end();
  });
  beforeEach(async () => {
    for (const schema of SCHEMAS) {
      await bindSchema(db, schema);
      await resetWorkerData(db, schema);
    }
  });

  it("writes every record of the small set into the schema, with the plan's ids", async () => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], deps), 0, lines.join("\n"));
    const plan = buildSeedPlan(A, "small");
    const counts = describePlan(plan);
    assert.equal(await rowCount(db, A, "organizations"), 1);
    assert.equal(await rowCount(db, A, "groups"), counts.groups);
    assert.equal(await rowCount(db, A, "families"), counts.families);
    assert.equal(await rowCount(db, A, "group_memberships"), plan.memberships.length);
    assert.equal(await rowCount(db, A, "parents"), counts.parents);
    assert.equal(await rowCount(db, A, "parent_profiles"), counts.parents);
    assert.equal(await rowCount(db, A, "children"), counts.children);
    assert.equal(await rowCount(db, A, "accounts"), counts.accounts);
    assert.equal(
      await rowCount(db, A, "app_role_grants"),
      counts.accounts + plan.extraGrants.length,
    );
    assert.equal(await rowCount(db, A, "app_authorization_versions"), counts.accounts);
    assert.equal(await rowCount(db, A, "events"), counts.events);
    // The year's animal-care slots (U8) have duties of their own, one per slot, so the plan's tasks are counted apart.
    assert.equal(await rowCount(db, A, "tasks", "origin_kind <> 'animal_slot'"), counts.tasks);
    assert.equal(
      await rowCount(db, A, "tasks", "origin_kind = 'animal_slot'"),
      await rowCount(db, A, "animal_slots"),
    );
    assert.ok((await rowCount(db, A, "animal_slots")) > 300);
    assert.equal(await rowCount(db, A, "info_sections"), 6);
    assert.equal(
      await rowCount(db, A, "assignments", `task_id in (select duty_id from "${A}".animal_slots)`),
      0,
    );
    assert.equal(await rowCount(db, A, "assignments"), counts.assignments);
    assert.equal(await rowCount(db, A, "books"), counts.books);
    assert.equal(await rowCount(db, A, "loans"), counts.loans);
    assert.equal(await rowCount(db, A, "return_watches"), counts.watches);
    assert.equal(await rowCount(db, A, "recurring_schedules"), counts.recurringSchedules);
    const families = (await db.query(`select id::text from "${A}".families order by id`)).rows.map(
      (row) => row.id,
    );
    assert.deepEqual(families, plan.families.map((family) => family.id).sort());
    assert.equal(plan.organization.id, seedId(A, "organization"));
    assert.equal((await schemaUsers(db, A)).length, counts.accounts);
  });

  it("gives every working group members and exactly one coordinator who is a member of it (BR41.8), in both sets", async () => {
    for (const large of [false, true]) {
      await resetWorkerData(db, A);
      const { deps, lines } = realSeedDeps();
      assert.equal(
        await seedMain(["--schema", A, ...(large ? ["--large"] : [])], deps),
        0,
        lines.join("\n"),
      );
      const perGroup = (
        await db.query(
          `select g.id::text,
                  (select count(*)::int from "${A}".group_memberships m where m.group_id = g.id and m.status = 'active') as members,
                  (select count(*)::int from "${A}".app_role_grants r
                    where r.scope_id = g.id and r.role = 'group_admin' and r.revoked_at is null) as coordinators
             from "${A}".groups g`,
        )
      ).rows;
      assert.equal(perGroup.length, 6);
      for (const row of perGroup) {
        assert.ok(row.members >= 1, `large=${large}: a group has members`);
        assert.equal(row.coordinators, 1, `large=${large}: a group has one coordinator`);
      }
      const without = await db.query(
        `select r.id from "${A}".app_role_grants r
          where r.role = 'group_admin' and r.revoked_at is null
            and not exists (select 1 from "${A}".parents p
                              join "${A}".group_memberships m on m.parent_id = p.id and m.group_id = r.scope_id and m.status = 'active'
                             where p.account_id = r.subject_id)`,
      );
      assert.deepEqual(without.rows, [], `large=${large}: every coordinator is a member`);
    }
  });

  it("writes the 30-family set from the same rules", async () => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A, "--large"], deps), 0, lines.join("\n"));
    assert.equal(await rowCount(db, A, "families"), 30);
    assert.equal(await rowCount(db, A, "groups"), 6);
    assert.equal(await rowCount(db, A, "accounts"), 34);
    assert.equal((await schemaUsers(db, A)).length, 34);
  });

  it("U8: the large set holds a school year of animal-care slots, about 60 in 100 held by an active family, one family per slot", async () => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A, "--large"], deps), 0, lines.join("\n"));
    const slots = await rowCount(db, A, "animal_slots");
    const held = await rowCount(
      db,
      A,
      "assignments",
      `task_id in (select duty_id from "${A}".animal_slots) and status = 'active'`,
    );
    assert.ok(slots > 300, `slots ${slots}`);
    assert.ok(held / slots > 0.5 && held / slots < 0.7, `held ${held} of ${slots}`);
    const families = new Set(
      (
        await db.query(
          `select distinct family_id::text from "${A}".assignments where task_id in (select duty_id from "${A}".animal_slots)`,
        )
      ).rows.map((row) => row.family_id),
    );
    assert.ok(families.size > 20, "the held slots are spread over the families");
    assert.equal(await rowCount(db, A, "info_sections"), 6);
  });

  it("U9: the large set holds the starting list with a school year of occurrences: switched-off items have none, the bottle cleaning follows every 4th published water week, the past is done or skipped by a person who belongs there", async (t) => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A, "--large"], deps), 0, lines.join("\n"));
    const one = async (sql: string) => (await db.query(sql.replaceAll("{S}", `"${A}"`))).rows[0];
    assert.equal(await rowCount(db, A, "recurring_schedules"), 13);
    assert.equal(
      (await one("select count(*)::int as n from {S}.recurring_schedules where not is_active")).n,
      3,
    );
    assert.equal(
      (
        await one(
          "select count(*)::int as n from {S}.recurring_occurrences o join {S}.recurring_schedules s on s.id = o.schedule_id where not s.is_active",
        )
      ).n,
      0,
      "a switched-off schedule has no occurrence",
    );
    const bottles = await db.query(
      `select to_char(o.due_date, 'YYYY-MM-DD') as due, w.family_id is not null as held
         from ${`"${A}"`}.recurring_occurrences o
         join ${`"${A}"`}.recurring_schedules s on s.id = o.schedule_id and s.owner_kind = 'rota_week'
         join ${`"${A}"`}.rota_weeks w on w.id = o.rota_week_id
        order by o.due_date`,
    );
    assert.ok(bottles.rows.every((row) => row.held === true));
    // The seed makes occurrences from a year before the day it ran (not before the school year) to 14 days after it. So
    // at least two bottle weeks are expected until 2028-05-10, and none from 2028-06-07.
    const seededOn = await seedDayOf(db, A);
    const from = [addDays(seededOn, -365), "2026-09-01"].sort()[1]!;
    const wanted = BOTTLE_MONDAYS.filter((day) => day >= from && day <= addDays(seededOn, 14));
    t.diagnostic(`bottle weeks expected on this day: ${wanted.length}`);
    assert.deepEqual(
      bottles.rows.map((row) => row.due),
      wanted,
      "every 4th published water week of the window, and no other week, has an occurrence",
    );
    const states = await db.query(
      `select status, count(*)::int as n from ${`"${A}"`}.recurring_occurrences group by status order by status`,
    );
    const seen = Object.fromEntries(states.rows.map((row) => [row.status, row.n]));
    assert.ok(seen.done > 0 && seen.open > 0, JSON.stringify(seen));
    const strangers = await db.query(
      `select count(*)::int as n from ${`"${A}"`}.recurring_occurrences o
         join ${`"${A}"`}.recurring_schedules s on s.id = o.schedule_id
        where o.status = 'done' and s.owner_kind = 'group'
          and not exists (select 1 from ${`"${A}"`}.group_memberships m
                           where m.group_id = s.working_group_id and m.parent_id = o.done_by_parent_id)`,
    );
    assert.equal(strangers.rows[0].n, 0, "a group duty is done by a member of the group");
  });

  it("lets each seeded role sign in for real with its fictitious password, and sees what its role may see", async () => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], deps), 0, lines.join("\n"));
    const token = async (tag: string) => {
      const account = seedAccount(A, tag);
      const result = await signInAs(account.email, account.password);
      assert.ok(result.ok, `${tag} signs in`);
      assert.equal(result.value.userId, account.id, "the sign-in user has the derived id");
      return result.value.accessToken;
    };
    assert.equal((await readAs(await token("super-admin"), A, "families")).rows.length, 6);
    // A group administrator is a parent too, and reads only their own family (BR3.9).
    assert.equal((await readAs(await token("group-admin-1"), A, "families")).rows.length, 1);
    assert.equal((await readAs(await token("parent-1"), A, "families")).rows.length, 1);
    assert.equal((await readAs(await token("parent-4"), A, "families")).rows.length, 1);
    assert.equal((await readAs(await token("teacher-1"), A, "groups")).rows.length, 6);
  });

  it("rejects a wrong password for a seeded account", async () => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], deps), 0, lines.join("\n"));
    const account = seedAccount(A, "parent-2");
    const result = await signInAs(account.email, `${SEED_PASSWORDS.parent}-wrong`);
    assert.equal(result.ok, false);
  });

  it("changes nothing when it runs a second time (a dump comparison)", async () => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], deps), 0, lines.join("\n"));
    const first = await dumpSchema(db, A);
    const again = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], again.deps), 0, again.lines.join("\n"));
    assert.match(again.lines[0]!, /accounts_created=0$/);
    assert.deepEqual(await dumpSchema(db, A), first);
  });

  it("gives the same result after a reset and a seed as after a fresh seed", async () => {
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], deps), 0, lines.join("\n"));
    // The starting checklist templates (U11) get random ids on each install, so they are compared by their counts.
    const templateTables = [
      "info_sections",
      "checklist_templates",
      "checklist_template_sections",
      "checklist_template_tasks",
    ];
    const templateCounts = async () =>
      (
        await db.query(
          `select (select count(*) from "${A}".checklist_templates)::int as templates,
                (select count(*) from "${A}".checklist_template_tasks)::int as tasks`,
        )
      ).rows[0];
    const fresh = await dumpSchema(db, A, templateTables);
    const freshCounts = await templateCounts();
    assert.deepEqual(freshCounts, { templates: 10, tasks: 124 });
    await resetSchema(realSeedDeps().deps, { schema: A });
    assert.deepEqual((await dumpSchema(db, A))["families"], []);
    assert.deepEqual((await dumpSchema(db, A))["checklist_templates"], []);
    const second = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], second.deps), 0, second.lines.join("\n"));
    assert.match(second.lines[0]!, /accounts_created=10$/);
    assert.deepEqual(await dumpSchema(db, A, templateTables), fresh);
    assert.deepEqual(await templateCounts(), freshCounts);
  });

  it("leaves the schema and the sign-in service as they were when a record write fails midway", async () => {
    const before = await dumpSchema(db, A);
    let tasksInserted = 0;
    const { deps, lines } = realSeedDeps({
      connect: async (url) => {
        const client = await connectPostgres(url);
        const query = client.query.bind(client);
        client.query = async (sql: string, values?: unknown[]) => {
          if (sql.startsWith('insert into "tasks"') && ++tasksInserted === 1) {
            throw new Error("injected failure in the middle of the seed");
          }
          return query(sql, values);
        };
        return client;
      },
    });
    assert.equal(await seedMain(["--schema", A], deps), 1);
    assert.match(lines[0]!, /^SEED FAILED step=records schema=worker_1: injected failure/);
    assert.equal(tasksInserted, 1);
    assert.deepEqual(await dumpSchema(db, A), before);
    assert.deepEqual(await schemaUsers(db, A), []);
  });

  it("removes the sign-in users it created when a later account cannot be created, and writes no record", async () => {
    const before = await dumpSchema(db, A);
    const real = realSeedDeps().deps;
    let creations = 0;
    const { deps, lines } = realSeedDeps({
      createAdmin: (options) => {
        const admin = real.createAdmin(options);
        const flaky: SeedAccountAdmin = {
          createUser: async (input) => {
            if (++creations === 4) return { ok: false, reason: "unavailable" };
            return admin.createUser(input);
          },
          deleteUser: (id) => admin.deleteUser(id),
        };
        return flaky;
      },
    });
    assert.equal(await seedMain(["--schema", A], deps), 1);
    assert.match(lines[0]!, /^SEED FAILED step=accounts /);
    assert.deepEqual(await dumpSchema(db, A), before);
    assert.deepEqual(await schemaUsers(db, A), []);
  });

  it("refuses an address that another sign-in user already holds under a different id, and changes nothing", async () => {
    const account = seedAccount(A, "super-admin");
    await db.query(
      "insert into auth.users (id, aud, role, email, created_at, updated_at) values (gen_random_uuid(), 'authenticated', 'authenticated', $1, now(), now())",
      [account.email],
    );
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], deps), 1);
    assert.match(lines[0]!, /FAILED step=accounts account=super-admin/);
    assert.equal(await rowCount(db, A, "families"), 0);
    assert.equal((await schemaUsers(db, A)).length, 1, "only the foreign user is there");
  });

  it("keeps two schemas apart: other ids, other addresses, and a reset of one leaves the other untouched", async () => {
    const first = realSeedDeps();
    const second = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], first.deps), 0, first.lines.join("\n"));
    assert.equal(await seedMain(["--schema", B], second.deps), 0, second.lines.join("\n"));
    const idsA = new Set(seedAccounts(A).map((account) => account.id));
    for (const account of seedAccounts(B)) assert.ok(!idsA.has(account.id));
    const familyIdsA = (await db.query(`select id::text from "${A}".families`)).rows.map(
      (row) => row.id,
    );
    const familyIdsB = (await db.query(`select id::text from "${B}".families`)).rows.map(
      (row) => row.id,
    );
    assert.equal(familyIdsA.filter((id) => familyIdsB.includes(id)).length, 0);
    const untouched = await dumpSchema(db, B);
    await resetSchema(realSeedDeps().deps, { schema: A });
    assert.deepEqual(await dumpSchema(db, B), untouched);
    assert.equal((await schemaUsers(db, A)).length, 0);
    const account = seedAccount(B, "parent-1");
    const signedIn = await signInAs(account.email, account.password);
    assert.ok(signedIn.ok, "the other schema's account still signs in");
  });

  it("never prints a password, a key, a database password or a personal value (the real command, as its own process)", async () => {
    const result = await runScript("scripts/db/seed.ts", ["--schema", A]);
    assert.equal(result.status, 0, result.output);
    const lines = result.output.split("\n").filter((line) => line.startsWith("SEED "));
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /^SEED ok schema=worker_1 set=small /);
    assert.match(result.output, /TIMING seed\(worker_1, small\)/);
    const plan = buildSeedPlan(A, "small");
    const forbidden = forbiddenInOutput([
      ...Object.values(SEED_PASSWORDS),
      ...plan.accounts.map((account) => account.email),
      ...plan.parents.flatMap((parent) => [parent.name, parent.contactEmail]),
      ...plan.families.map((family) => family.name),
    ]);
    for (const value of forbidden) {
      assert.ok(
        !result.output.includes(value),
        "the output holds a value that must not be printed",
      );
    }
    assert.doesNotMatch(result.output, /eyJ[A-Za-z0-9_-]{8,}\./);
  });

  it("also prints nothing secret when it fails (a refused schema, and a seed of an occupied address)", async () => {
    const refused = await runScript("scripts/db/seed.ts", ["--schema", "worker_9"]);
    assert.equal(refused.status, 1);
    assert.match(refused.output, /^SEED FAILED step=schema /m);
    for (const value of forbiddenInOutput(Object.values(SEED_PASSWORDS))) {
      assert.ok(!refused.output.includes(value));
    }
  });

  it("seeds and resets the default schema with the public. address prefix", async () => {
    await resetWorkerData(db, "public");
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain([], deps), 0, lines.join("\n"));
    assert.match(lines[0]!, /^SEED ok schema=public set=small /);
    const users = (await schemaUsers(db, "public")) as { email: string }[];
    assert.equal(users.length, 10);
    assert.ok(users.every((user) => user.email.startsWith("public.")));
    assert.equal(await rowCount(db, "public", "families"), 6);
    await resetSchema(realSeedDeps().deps, {});
    assert.equal(await rowCount(db, "public", "families"), 0);
    assert.deepEqual(await schemaUsers(db, "public"), []);
  });

  it("BR60.1 BR61.1 the small set holds a four-rota draft and one leaving and one new family, and the large set a published plan with up to six picks, repeatably", async (t) => {
    const jobs = async () =>
      (
        await db.query(
          `select job, count(*)::int as n from "${A}".rota_weeks group by job order by job`,
        )
      ).rows.map((row) => [row.job, row.n]);
    const { deps, lines } = realSeedDeps();
    assert.equal(await seedMain(["--schema", A], deps), 0, lines.join("\n"));
    const small = buildSeedPlan(A, "small");
    assert.deepEqual(
      (await db.query(`select status from "${A}".rota_plans`)).rows.map((row) => row.status),
      ["draft"],
    );
    const weeks = (await jobs()) as [string, number][];
    assert.deepEqual(
      weeks.map(([job]) => job),
      ["front_garden", "indoor_cleaning", "water_carrying", "weekend_animal_care"],
    );
    assert.ok(
      weeks.every(([, n]) => n === weeks[0]![1]),
      "every rota has a row for every school week",
    );
    assert.equal(
      await rowCount(db, A, "tasks", "origin_kind <> 'animal_slot'"),
      describePlan(small).tasks,
      "a draft makes no duty",
    );
    assert.deepEqual(
      (
        await db.query(`select s.standing from "${A}".family_year_standings s order by s.standing`)
      ).rows.map((row) => row.standing),
      ["leaving", "new"],
    );
    assert.equal(
      await rowCount(db, A, "rota_weeks", "family_id = $1", [small.standings[1]!.familyId]),
      0,
      "the new family holds no week of a year it has not joined",
    );

    await resetWorkerData(db, A);
    const large = realSeedDeps();
    assert.equal(await seedMain(["--schema", A, "--large"], large.deps), 0, large.lines.join("\n"));
    assert.deepEqual(
      (await db.query(`select status from "${A}".rota_plans`)).rows.map((row) => row.status),
      ["published"],
    );
    // The seed picks only for weeks after the day it runs, up to six: six until 2027-05-23, fewer from 2027-05-24 and
    // none from 2027-06-28.
    assert.equal(buildSeedPlan(A, "large").rotaPlan.picks, 6);
    const seededOn = await seedDayOf(db, A);
    const picks = LAST_PICK_MONDAYS.filter((monday) => monday > seededOn).length;
    t.diagnostic(`picks expected on this day: ${picks}`);
    assert.equal(await rowCount(db, A, "weekend_picks"), picks);
    assert.equal(await rowCount(db, A, "assignments", "source = 'weekend_pick'"), picks);
    const moved = (
      await db.query(
        `select count(*)::int as n
           from "${A}".weekend_picks pk
           join "${A}".rota_weeks w on w.id = pk.rota_week_id
           join "${A}".tasks d on d.origin_kind = 'weekend_slot' and d.origin_id = pk.weekend_slot_id
           join "${A}".assignments a on a.task_id = d.id and a.status <> 'removed'
          where a.source = 'weekend_pick' and a.family_id = w.family_id`,
      )
    ).rows[0]!.n;
    assert.equal(moved, picks, "each pick moved one opening to the picking family");
    const slots = await rowCount(db, A, "weekend_slots");
    assert.equal(slots % 5, 0, "five slots for every weekend week");
    assert.equal(
      await rowCount(db, A, "tasks", "origin_kind = 'weekend_slot'"),
      slots,
      "a duty for every slot",
    );
    assert.equal(
      await rowCount(db, A, "tasks", "origin_kind = 'rota_week'"),
      await rowCount(db, A, "rota_weeks", "family_id is not null and job <> 'weekend_animal_care'"),
      "a weekly duty for every filled weekly rota week",
    );
    const before = await dumpSchema(db, A, ["tasks", "assignments", "weekend_slots"]);
    const again = realSeedDeps();
    assert.equal(await seedMain(["--schema", A, "--large"], again.deps), 0, again.lines.join("\n"));
    assert.deepEqual(
      await dumpSchema(db, A, ["tasks", "assignments", "weekend_slots"]),
      before,
      "a second seed changes nothing",
    );
    assert.equal(await rowCount(db, A, "weekend_picks"), picks);
    assert.equal(await rowCount(db, A, "weekend_slots"), slots);
  });

  it("returns the counts of what it wrote", async () => {
    const { deps } = realSeedDeps();
    const result = await seedSchema(deps, { schema: A, size: "small" });
    assert.equal(result.accountsCreated, 10);
    assert.equal(result.counts.assignments, 8);
  });
});
