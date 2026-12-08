import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createAdminAccess } from "../../src/identity/admin-client.ts";
import { createSmtpTransport } from "../../src/identity/mail.ts";
import { main } from "../../scripts/timed-run.ts";
import { bindSchema, openDatabase, serviceKey, stackSettings } from "../database/stack-support.ts";
import { removeFamily } from "./support/removal.ts";
import { SERIOUS, bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Browser regressions for the database fixes of the QA run of 7 December 2026: QA-36-01 (a duty that has started or
 * closed shows a disabled sign-up button with its reason; an open one still signs up), QA-36-05 (a sign-up reaches the
 * parent as an e-mail through the normal delivery run, on the local mail catcher) and QA-36-07 (a family removed 721
 * hours ago has no Restore button). Every test starts from the same seed; times are set relative to the database's own
 * clock in this project's worker schema. All names are the seed's invented ones.
 */
const world = bindSeededSchema();
const MAIL_API = "http://127.0.0.1:54324/api/v1";

// The seed leaves the decorating task of the first group open with one place left, and the first task of the second
// group open to every family (BR4.1).
const DECORATING = "task:1:2";
const OTHER_GROUP_TASK = "task:2:1";

test.beforeEach(async () => {
  await world().reseed();
});

/** Runs one statement through the owner connection in this project's worker schema. */
async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const db = await openDatabase();
  try {
    await bindSchema(db, world().schema);
    return (await db.query(text, params)).rows as T[];
  } finally {
    await db.end();
  }
}

async function axe(page: Page, label: string) {
  await page.waitForLoadState("networkidle");
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter(SERIOUS), label).toEqual([]);
}

async function openDuty(page: Page, key: string) {
  await page.goto(`/szulo/feladatok/${world().id(key)}`);
  await page.waitForLoadState("networkidle");
}

async function expectBlocked(page: Page, reason: string) {
  const button = page.getByTestId("signup-blocked-button");
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("duty-closed-state")).toHaveText(reason);
  await expect(page.getByTestId("signup-form")).toHaveCount(0);
  // The button stays reachable by keyboard, and pressing it sends nothing: the family still has no place on the task.
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("signup-blocked-button")).toBeVisible();
}

async function placesOf(task: string, accountTag: string): Promise<number> {
  const [row] = await sql<{ n: number }>(
    `select count(*)::int as n from assignments a
       join parents p on p.family_id = a.family_id
      where a.task_id = $1 and p.account_id = $2 and a.status <> 'removed'`,
    [world().id(task), world().account(accountTag).id],
  );
  return row!.n;
}

test("@a11y QA-36-01 a started duty and a closed duty show the sign-up disabled with the reason", async ({
  page,
}) => {
  await sql(
    `update tasks set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour' where id = $1`,
    [world().id(OTHER_GROUP_TASK)],
  );
  await sql(`update tasks set status = 'closed' where id = $1`, [world().id(DECORATING)]);
  await signInAs(page, world().account("parent-1"));

  await openDuty(page, OTHER_GROUP_TASK);
  await expect(page.getByTestId("duty-detail-state")).toContainText("Jelentkezés lezárva");
  await expectBlocked(page, "A feladat már elkezdődött.");
  await axe(page, "started duty detail");
  expect(await placesOf(OTHER_GROUP_TASK, "parent-1")).toBe(0);

  await openDuty(page, DECORATING);
  await expectBlocked(page, "A jelentkezés lezárult.");
  await axe(page, "closed duty detail");
  expect(await placesOf(DECORATING, "parent-1")).toBe(0);
});

test("QA-36-01 an open duty still signs up", async ({ page }) => {
  await signInAs(page, world().account("parent-1"));
  await openDuty(page, DECORATING);
  await expect(page.getByTestId("signup-blocked")).toHaveCount(0);
  await page.getByTestId("signup-form-submit-button").click();
  await expect(page.getByTestId("signup-form-state-success")).toContainText("jelentkezés sikerült");
  expect(await placesOf(DECORATING, "parent-1")).toBe(1);
});

/** The ids of the caught messages to one address, newest first. */
async function caughtTo(address: string): Promise<string[]> {
  const found = (await (
    await fetch(`${MAIL_API}/search?query=${encodeURIComponent(`to:${address}`)}`)
  ).json()) as { messages: { ID: string }[] };
  return found.messages.map((message) => message.ID);
}

test("QA-36-05 a sign-up reaches the parent as an e-mail through the normal delivery run", async ({
  page,
  baseURL,
}) => {
  const parent = world().account("parent-1");
  const before = new Set(await caughtTo(parent.email));
  await signInAs(page, parent);
  await openDuty(page, DECORATING);
  await page.getByTestId("signup-form-submit-button").click();
  await expect(page.getByTestId("signup-form-state-success")).toBeVisible();
  const [queued] = await sql<{ n: number }>(
    `select count(*)::int as n from email_deliveries d join parents p on p.id = d.parent_id
      where p.account_id = $1 and d.kind = 'sign_up_confirmed' and d.status = 'queued'`,
    [parent.id],
  );
  expect(queued!.n).toBe(1);

  const settings = stackSettings();
  const logs: string[] = [];
  const code = await main(["--mode", "deliver"], {
    environment: {
      SUPABASE_URL: settings.apiUrl,
      SUPABASE_SERVICE_ROLE_KEY: serviceKey(),
      DATABASE_SCHEMA: world().schema,
      APP_PUBLIC_URL: baseURL ?? "http://127.0.0.1:3100",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: "54325",
      SMTP_FROM: "no-reply@example.test",
    },
    readFile: () => undefined,
    createAdmin: createAdminAccess,
    createTransport: createSmtpTransport,
    now: () => Date.now(),
    log: (line) => logs.push(line),
  });
  expect(code, logs.join("\n")).toBe(0);

  const [title] = await sql<{ title: string }>("select title from tasks where id = $1", [
    world().id(DECORATING),
  ]);
  let fresh: string | undefined;
  await expect
    .poll(async () => {
      fresh = (await caughtTo(parent.email)).find((id) => !before.has(id));
      return fresh !== undefined;
    })
    .toBe(true);
  const message = (await (await fetch(`${MAIL_API}/message/${fresh}`)).json()) as {
    To: { Address: string }[];
    Subject: string;
  };
  expect(message.To.map((to) => to.Address)).toEqual([parent.email]);
  expect(message.Subject).toBe(`Jelentkezés megerősítve: ${title!.title}`);
});

test("@a11y QA-36-07 a family removed 721 hours ago has no Restore button", async ({ page }) => {
  const family = world().id("family:1");
  await signInAs(page, world().account("super-admin"));
  await removeFamily(page, family);
  await sql(`update families set archived_at = now() - interval '721 hours' where id = $1`, [
    family,
  ]);
  await page.goto(`/admin/archivum/${family}`);
  await expect(page.getByTestId("admin-restore-window-passed")).toHaveText(
    "A 30 napos visszaállítási idő lejárt.",
  );
  await expect(page.getByTestId("admin-record-restore-form")).toHaveCount(0);
  await expect(page.getByTestId("admin-family-restore-summary")).toHaveCount(0);
  await axe(page, "archive detail past the window");
});
