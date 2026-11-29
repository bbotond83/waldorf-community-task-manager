import assert from "node:assert/strict";
import type pg from "pg";
import { buildSeedPlan } from "../../scripts/db/seed/index.ts";
import { callFunction, nextKey } from "./directory-support.ts";
import { ensureAccount } from "./stack-support.ts";

/**
 * The world both checklist speed checks measure (U11, NFR9.5 to NFR9.8), built on top of an already seeded 30-family
 * large set in one worker copy. The seed has no big-cleaning event, so one is made here: a summer community event with
 * its own dates (a Saturday at 10:00 Budapest time in the fifth week after the current one, so nothing depends on the
 * day the check runs), the whole Nagytakarítás template copied into it, its tasks mostly taken and some done, and the
 * other parts of the event page (notices, roles, sign-ups, food offers). All data is invented.
 *
 * The shape of the claims, set per task in list order:
 * - the template needs one helper everywhere, so the event's own copy is changed on some parents' tasks: every fifth
 *   task needs two and has one claim (a free place), the one after it needs three and has three;
 * - every other task, the organisers' tasks included, needs one and has one claim, so every task has a claim;
 * - every fourth full parents' task is marked done by its first claimant.
 */

export const BIG_CLEANING = "Nagytakarítás";
export const BIG_CLEANING_SECTIONS = 10;
export const BIG_CLEANING_TASKS = 94;
export const BIG_CLEANING_ORGANISER_TASKS = 9;
export const BIG_CLEANING_PARENT_TASKS = BIG_CLEANING_TASKS - BIG_CLEANING_ORGANISER_TASKS;
export const EVENT_NOTICES = 10;
export const EVENT_ROLES = 4;
const WEEKS_AHEAD = 5;

export interface TimingParent {
  id: string;
  family: string;
  account: string;
}

export interface BigCleaningWorld {
  organization: string;
  superAdmin: string;
  /** The community's own Nagytakarítás template. */
  template: string;
  /** The summer event with the full, mostly taken checklist. */
  event: string;
  /** Every active parent with an active account and a family, in id order. */
  parents: TimingParent[];
  /** The parent marked as organiser of the event; holds the claims on the organisers' tasks. */
  organiser: TimingParent;
  /** Totals read back from the database after the build. */
  claims: number;
  done: number;
  /** The same totals without the organisers' section: what a parent outside the organising team sees. */
  parentClaims: number;
  parentDone: number;
}

export interface TemplatePayloadTask {
  title: string;
  [field: string]: unknown;
}

export interface TemplatePayload {
  name: string;
  description: string | null;
  default_lead_days: number | null;
  sections: { title: string; kind: string; tasks: TemplatePayloadTask[] }[];
}

export interface TemplateItem extends TemplatePayload {
  id: string;
  version: number;
}

export const timingCall = (
  db: pg.Client,
  schema: string,
  account: string,
  sql: string,
  values: readonly unknown[] = [],
) => callFunction(db, schema, account, sql, values);

/** One template as its manager reads it. */
export async function readTemplate(
  db: pg.Client,
  schema: string,
  account: string,
  template: string,
): Promise<TemplateItem> {
  const read = await timingCall(db, schema, account, "template_get($1)", [template]);
  assert.equal(read.state, "success", JSON.stringify(read));
  return read.item as TemplateItem;
}

/** What `template_save` takes for the whole content of a template that was read. */
export function payloadOf(item: TemplateItem): TemplatePayload {
  return {
    name: item.name,
    description: item.description,
    default_lead_days: item.default_lead_days,
    sections: item.sections.map((section) => ({
      title: section.title,
      kind: section.kind,
      tasks: section.tasks.map((task) => {
        const fields: Record<string, unknown> = { ...task };
        delete fields.id;
        delete fields.position;
        return fields as TemplatePayloadTask;
      }),
    })),
  };
}

/** A summer community event with the fixed dates of this check, a sign-up deadline and food sign-up on. */
export async function insertSummerEvent(
  db: pg.Client,
  organization: string,
  title: string,
): Promise<string> {
  const inserted = await db.query(
    `with day as (
       select date_trunc('week', now() at time zone 'Europe/Budapest')
                + make_interval(weeks => $3::integer, days => 5) as d)
     insert into events (organization_id, group_id, title, location, starts_at, ends_at, is_summer, food_signup_on,
                         signup_deadline)
     select $1, null, $2, 'Próbaterem', (d + interval '10 hours') at time zone 'Europe/Budapest',
            (d + interval '16 hours') at time zone 'Europe/Budapest', true, true, (d - interval '3 days')::date
       from day
     returning id,
       extract(isodow from starts_at at time zone 'Europe/Budapest')::int as weekday,
       to_char(starts_at at time zone 'Europe/Budapest', 'HH24:MI') as clock,
       starts_at > now() + interval '28 days' as ahead`,
    [organization, title, WEEKS_AHEAD],
  );
  const { id, ...dates } = inserted.rows[0];
  assert.deepEqual(dates, { weekday: 6, clock: "10:00", ahead: true });
  return id as string;
}

/** Notices, roles (one of them the organiser mark), and one sign-up and food offer per parent. */
async function addEventParts(
  db: pg.Client,
  organization: string,
  event: string,
  parents: TimingParent[],
  organiser: TimingParent,
): Promise<void> {
  await db.query(
    `insert into event_notices (organization_id, event_id, position, text)
     select $1, $2, n, 'Kitalált tudnivaló az időméréshez: ' || n from generate_series(1, $3::int) as n`,
    [organization, event, EVENT_NOTICES],
  );
  await db.query(
    `insert into event_roles (organization_id, event_id, name, parent_id, is_organiser)
     values ($1, $2, 'Szervező', $3, true)`,
    [organization, event, organiser.id],
  );
  await db.query(
    `insert into event_roles (organization_id, event_id, name, person_name)
     select $1, $2, 'Kitalált szerep ' || n, 'Kitalált segítő ' || n from generate_series(2, $3::int) as n`,
    [organization, event, EVENT_ROLES],
  );
  const ids = parents.map((parent) => parent.id);
  const families = parents.map((parent) => parent.family);
  await db.query(
    `insert into event_signups (organization_id, event_id, parent_id, family_id, note)
     select $1, $2, p.parent, p.family, 'Kitalált jelentkezés az időméréshez'
       from unnest($3::uuid[], $4::uuid[]) as p(parent, family)`,
    [organization, event, ids, families],
  );
  await db.query(
    `insert into food_offers (organization_id, event_id, parent_id, category, text)
     select $1, $2, p.parent, 'savoury', 'Kitalált sós sütemény' from unnest($3::uuid[]) as p(parent)`,
    [organization, event, ids],
  );
}

/** The claims and done marks described above, written as the schema owner; the deferred capacity trigger still runs. */
async function fillChecklist(
  db: pg.Client,
  event: string,
  claimants: TimingParent[],
  organiser: TimingParent,
): Promise<void> {
  const tasks = (
    await db.query(
      `select t.id, s.kind from event_checklist_tasks t join event_checklist_sections s on s.id = t.section_id
        where t.event_id = $1 order by s.position, t.position`,
      [event],
    )
  ).rows as { id: string; kind: string }[];
  const claims: { task: string; parent: TimingParent }[] = [];
  const doneTasks: string[] = [];
  const doneBy: string[] = [];
  let parentTask = 0;
  let fullTask = 0;
  let next = 0;
  for (const task of tasks) {
    if (task.kind === "organisers") {
      claims.push({ task: task.id, parent: organiser });
      continue;
    }
    const shape = parentTask % 5;
    parentTask += 1;
    const helpers = shape === 0 ? 2 : shape === 1 ? 3 : 1;
    const taken = shape === 1 ? 3 : 1;
    if (helpers > 1) {
      await db.query("update event_checklist_tasks set helpers_needed = $2 where id = $1", [
        task.id,
        helpers,
      ]);
    }
    const first = claimants[next % claimants.length]!;
    for (let place = 0; place < taken; place += 1) {
      claims.push({ task: task.id, parent: claimants[next % claimants.length]! });
      next += 1;
    }
    if (taken === helpers) {
      if (fullTask % 4 === 0) {
        doneTasks.push(task.id);
        doneBy.push(first.id);
      }
      fullTask += 1;
    }
  }
  await db.query(
    `insert into checklist_claims (organization_id, event_id, task_id, parent_id, family_id, note)
     select t.organization_id, t.event_id, t.id, c.parent, c.family, 'Kitalált megjegyzés az időméréshez'
       from unnest($1::uuid[], $2::uuid[], $3::uuid[]) as c(task, parent, family)
       join event_checklist_tasks t on t.id = c.task`,
    [
      claims.map((claim) => claim.task),
      claims.map((claim) => claim.parent.id),
      claims.map((claim) => claim.parent.family),
    ],
  );
  await db.query(
    `update event_checklist_tasks t set done_at = now(), done_by_parent_id = d.parent
       from unnest($1::uuid[], $2::uuid[]) as d(task, parent) where t.id = d.task`,
    [doneTasks, doneBy],
  );
}

/** Builds the world on the seeded large set of `schema`; the connection's search path must already be that schema. */
export async function buildBigCleaning(db: pg.Client, schema: string): Promise<BigCleaningWorld> {
  const plan = buildSeedPlan(schema, "large");
  const organization = plan.organization.id;
  // The seeded accounts get a database sign-in session, so the functions can be called as them.
  for (const account of plan.accounts) {
    await ensureAccount(db, { id: account.id, organization, email: account.email });
  }
  const superAdmin = plan.accounts.find((account) => account.role === "super_admin")!.id;
  const parents = (
    await db.query(
      `select p.id, p.family_id as family, a.id as account from parents p
         join accounts a on a.id = p.account_id and a.status = 'active'
        where p.organization_id = $1 and p.status = 'active' and p.family_id is not null order by p.id`,
      [organization],
    )
  ).rows as TimingParent[];
  assert.ok(parents.length >= 30, `${parents.length} parents with an account`);

  // The seed already installs the starting templates; installing again adds nothing and leaves one big cleaning.
  await db.query("select checklist_starting_templates_install($1::uuid)", [organization]);
  const templates = await db.query(
    `select id from checklist_templates
      where organization_id = $1 and working_group_id is null and name = $2 and not is_removed`,
    [organization, BIG_CLEANING],
  );
  assert.equal(templates.rowCount, 1, "one community big-cleaning template");
  const template = templates.rows[0].id as string;

  // The first parent of family 1 is the parent whose view the checks measure, so another one is the organiser.
  const viewer = plan.accounts.find((account) => account.tag === "parent-1")!.id;
  const organiser = parents.find((parent) => parent.account !== viewer)!;
  const event = await insertSummerEvent(db, organization, "Időmérési nagytakarítás");
  const copied = await timingCall(db, schema, superAdmin, "checklist_copy_template($1, $2, $3)", [
    nextKey("timing-copy"),
    event,
    template,
  ]);
  assert.equal(copied.state, "success", JSON.stringify(copied));
  await fillChecklist(db, event, parents, organiser);
  await addEventParts(db, organization, event, parents, organiser);

  const totals = (
    await db.query(
      `select count(distinct s.id)::int as sections,
              count(distinct t.id)::int as tasks,
              count(distinct t.id) filter (where s.kind = 'organisers')::int as "organiserTasks",
              count(distinct t.id) filter (where c.id is null)::int as "unclaimedTasks",
              count(c.id)::int as claims,
              count(c.id) filter (where s.kind <> 'organisers')::int as "parentClaims",
              count(distinct t.id) filter (where t.done_at is not null)::int as done,
              count(distinct t.id) filter (where t.done_at is not null and s.kind <> 'organisers')::int as "parentDone",
              count(distinct t.id) filter (where t.helpers_needed <=
                (select count(*) from checklist_claims x where x.task_id = t.id))::int as "fullTasks"
         from event_checklist_sections s
         join event_checklist_tasks t on t.section_id = s.id
         left join checklist_claims c on c.task_id = t.id
        where s.event_id = $1`,
      [event],
    )
  ).rows[0] as Record<string, number>;
  // 85 parents' tasks: 17 with one of two places taken, 17 with three of three, 51 with one of one.
  assert.deepEqual(totals, {
    sections: BIG_CLEANING_SECTIONS,
    tasks: BIG_CLEANING_TASKS,
    organiserTasks: BIG_CLEANING_ORGANISER_TASKS,
    unclaimedTasks: 0,
    claims: 128,
    parentClaims: 119,
    done: 17,
    parentDone: 17,
    fullTasks: 77,
  });
  return {
    organization,
    superAdmin,
    template,
    event,
    parents,
    organiser,
    claims: totals.claims!,
    done: totals.done!,
    parentClaims: totals.parentClaims!,
    parentDone: totals.parentDone!,
  };
}
