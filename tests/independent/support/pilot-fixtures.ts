import { randomBytes, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type pg from "pg";
import { actor, messages, submit, type PilotActor } from "./pilot-target.ts";

export async function one(db: pg.Client, sql: string, values: unknown[] = []) {
  const { rows } = await db.query(sql, values);
  if (rows.length !== 1) throw new Error("Independent QA expected one fixture or result row");
  return rows[0]!;
}

export function marker() {
  return `IQA ${randomBytes(6).toString("hex")}`;
}

export async function member(db: pg.Client, label: string) {
  return await one(
    db,
    "select p.id, p.family_id, p.account_id, p.organization_id from parents p " +
      "join accounts a on a.id=p.account_id where a.email=$1",
    [actor(label).email],
  );
}

export async function familyFixture(db: pg.Client, count = 1) {
  const org = await one(db, "select id from organizations");
  const name = marker();
  const family = randomUUID();
  await db.query("insert into families (id, organization_id, display_name) values ($1,$2,$3)", [
    family,
    org.id,
    name,
  ]);
  const parents: (PilotActor & { id: string; name: string })[] = [];
  for (let i = 0; i < count; i++) {
    const id = randomUUID();
    const person = {
      id,
      name: `${name} Szülő ${i + 1}`,
      email: `iqa-${randomBytes(8).toString("hex")}@example.test`,
      password: `Teszt-${randomBytes(8).toString("hex")}-7`,
    };
    await db.query(
      "insert into parents (id, organization_id, family_id, display_name) values ($1,$2,$3,$4)",
      [id, org.id, family, person.name],
    );
    await db.query(
      "insert into parent_profiles(parent_id,organization_id,email_on_record) values ($1,$2,$3)",
      [id, org.id, person.email],
    );
    parents.push(person);
  }
  await db.query(
    "insert into children (organization_id, family_id, display_name) values ($1,$2,$3)",
    [org.id, family, `${name} Gyerek`],
  );
  return { family, name, parents, org: org.id };
}

export async function groups(db: pg.Client) {
  const { rows } = await db.query(
    "select id, name, organization_id from groups where status='active' order by id limit 2",
  );
  if (rows.length !== 2) throw new Error("Independent QA needs two fixture working groups");
  return rows as { id: string; name: string; organization_id: string }[];
}

export async function dutyFixture(
  db: pg.Client,
  opts: {
    capacity?: number;
    minutes?: number;
    group?: string;
    title?: string;
    family?: string;
  } = {},
) {
  const [first] = await groups(db);
  const title = opts.title ?? marker();
  const id = randomUUID();
  const org = first!.organization_id;
  await db.query(
    "insert into tasks (id, organization_id, group_id, title, capacity, starts_at, ends_at, location) " +
      "values ($1,$2,$3,$4,$5,now()+make_interval(mins=>$6),now()+make_interval(mins=>($6::int+30)), 'QA udvar')",
    [id, org, opts.group ?? first!.id, title, opts.capacity ?? 2, opts.minutes ?? 7200],
  );
  if (opts.family) await placeFixture(db, { id, org }, opts.family);
  return { id, title, org };
}

export async function placeFixture(
  db: pg.Client,
  task: { id: string; org: string },
  family: string,
) {
  const saved = await one(
    db,
    "insert into assignments (organization_id, task_id, family_id, source) " +
      "values ($1,$2,$3,'admin_assign') returning id",
    [task.org, task.id, family],
  );
  return saved.id as string;
}

export async function places(db: pg.Client, task: string) {
  return (
    await db.query(
      "select id, family_id, status from assignments where task_id=$1 " +
        "and status<>'removed' order by family_id",
      [task],
    )
  ).rows;
}

export async function requestRow(db: pg.Client, task: string) {
  return one(db, "select id, status, reason from change_requests where source_task_id=$1", [task]);
}

export async function sendInvitation(
  page: Page,
  family: string,
  person: { id: string; email: string },
  already = 0,
) {
  await page.goto(`/admin/nyilvantartasok/${family}`);
  await submit(page, `admin-parent-invite-${person.id}-submit-button`);
  let inbox: Awaited<ReturnType<typeof messages>> = [];
  await expect
    .poll(
      async () => {
        inbox = await messages(person.email);
        return inbox.length;
      },
      { message: "one new dedicated invitation message" },
    )
    .toBe(already + 1);
  const mail = inbox[0]!;
  expect(mail.Subject).toMatch(/meghívó/i);
  expect(mail.To.map(({ Address }) => Address)).toEqual([person.email]);
  const link = mail.Text.match(/http:\/\/127\.0\.0\.1:3200\/meghivas\/[A-Za-z0-9_-]{43}/)?.[0];
  if (!link) throw new Error("No dedicated QA invitation link in the message");
  return new URL(link).pathname;
}

export async function acceptInvitation(page: Page, link: string, person: PilotActor) {
  await page.goto(link);
  await expect(page.getByTestId("real-invitation-valid")).toBeVisible();
  await page.getByTestId("accept-invitation-password").fill(person.password);
  await submit(page, "accept-invitation-submit");
  await expect
    .poll(() => !new URL(page.url()).pathname.startsWith("/meghivas/"), {
      message: "invitation acceptance moves into the app",
    })
    .toBe(true);
}

export async function requestCancellation(page: Page, task: string, reason: string) {
  await page.goto(`/szulo/feladatok/${task}/lemondas`);
  await page.getByTestId("cancellation-reason-input").fill(reason);
  await submit(page, "cancellation-request-form-submit-button");
  await expect(page.getByTestId("cancellation-pending-panel")).toBeVisible();
}

export async function decideCancellation(page: Page, request: string, approval = true) {
  await page.goto(`/admin/jovahagyasok/${request}`);
  await page
    .getByTestId(approval ? "admin-approval-approve-radio" : "admin-approval-reject-radio")
    .check();
  await submit(page, "admin-approval-decision-form-submit-button");
  await expect(page.getByTestId("admin-approval-decision-form-state-success")).toBeVisible();
}

export async function removeFamily(page: Page, family: string) {
  await page.goto(`/admin/nyilvantartasok/${family}/eltavolitas`);
  await expect(page.getByTestId("admin-removal-counts")).toBeVisible();
  await submit(page, "admin-family-remove-form-submit-button");
  await expect(page.getByTestId("admin-removal-success")).toBeVisible();
}
