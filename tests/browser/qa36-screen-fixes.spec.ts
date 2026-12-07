import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { bindSchema, openDatabase } from "../database/stack-support.ts";
import { SERIOUS, bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Browser regressions for the screen and app fixes of the QA run of 7 December 2026: QA-36-02 (an empty cancellation
 * reason is accepted), QA-36-03 (the deciding administrator sees the reason, others do not), QA-36-04 (a request is
 * urgent with 48 hours or less left) and QA-36-06 (the data protection run keeps its result after the family leaves the
 * list). Every test starts from the same seed; times are set relative to the database's own clock in this project's
 * worker schema. All names are the seed's invented ones.
 */
const world = bindSeededSchema();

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
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter(SERIOUS), label).toEqual([]);
}

/** The first parent asks to give up the baking task; an empty reason sends no reason. */
async function requestCancellation(page: Page, reason: string) {
  await signInAs(page, world().account("parent-1"));
  await page.goto(`/szulo/feladatok/${world().id("task:1:1")}/lemondas`);
  await page.waitForLoadState("networkidle");
  const field = page.getByTestId("cancellation-reason-input");
  await expect(field).not.toHaveAttribute("required", /.*/);
  if (reason) await field.fill(reason);
  await page.getByTestId("cancellation-request-form-submit-button").click();
  await expect(page.getByTestId("cancellation-request-form-state-success")).toBeVisible();
}

async function latestRequest() {
  const [row] = await sql<{ id: string; reason: string | null; status: string }>(
    `select id, reason, status from change_requests where kind = 'cancellation'
      order by created_at desc limit 1`,
  );
  return row!;
}

/** Moves the baking task's start to `hours` from the database's now. */
async function startTaskIn(hours: number) {
  await sql(
    `update tasks set starts_at = now() + make_interval(secs => $2), ends_at = now() + make_interval(secs => $2 + 3600)
              where id = $1`,
    [world().id("task:1:1"), hours * 3600],
  );
}

test("@a11y QA-36-02 an empty cancellation reason is accepted and the place stays held", async ({
  page,
}) => {
  await requestCancellation(page, "");
  await axe(page, "cancellation result");
  const request = await latestRequest();
  expect(request).toMatchObject({ reason: null, status: "open" });
  const [place] = await sql<{ status: string }>(
    `select a.status from assignments a join change_requests r on r.assignment_id = a.id where r.id = $1`,
    [request.id],
  );
  expect(place!.status).toBe("cancellation_pending");
});

test("@a11y QA-36-03 the deciding administrators see the reason; a teacher and another family do not", async ({
  page,
}) => {
  await requestCancellation(page, "Átmeneti akadály.");
  const { id } = await latestRequest();
  for (const tag of ["super-admin", "group-admin-1"]) {
    await signInAs(page, world().account(tag));
    await page.goto("/admin/jovahagyasok");
    await expect(page.getByTestId("admin-approvals-intro")).toHaveText(
      "A jogosult működési kör kérelmei. Az indoklást a kérelem részletei között látod.",
    );
    await expect(page.getByTestId("admin-approvals-list")).not.toContainText("Átmeneti akadály.");
    await page.goto(`/admin/jovahagyasok/${id}`);
    await expect(page.getByTestId("admin-approval-reason"), tag).toHaveText(
      "Indoklás: Átmeneti akadály.",
    );
    await axe(page, `${tag} approval detail`);
  }
  for (const tag of ["teacher-1", "parent-2"]) {
    await signInAs(page, world().account(tag));
    await page.goto(`/admin/jovahagyasok/${id}`);
    await expect(
      page.getByRole("heading", { name: "Nincs jogosultság", exact: true }),
    ).toBeVisible();
    await expect(page.locator("body"), tag).not.toContainText("Átmeneti akadály.");
  }
});

test("QA-36-03 a request without a reason says so on the detail", async ({ page }) => {
  await requestCancellation(page, "");
  const { id } = await latestRequest();
  await signInAs(page, world().account("super-admin"));
  await page.goto(`/admin/jovahagyasok/${id}`);
  await expect(page.getByTestId("admin-approval-reason")).toHaveText(
    "Indoklás: Nem adott meg indoklást.",
  );
});

test("@a11y QA-36-04 a request is urgent with 47 hours left, not with 49, and an expired one is not listed as urgent", async ({
  page,
}) => {
  await requestCancellation(page, "Átmeneti akadály.");
  const { id } = await latestRequest();
  await signInAs(page, world().account("super-admin"));

  await startTaskIn(47);
  await page.goto("/admin/jovahagyasok");
  await expect(page.getByTestId(`admin-approvals-urgent-${id}`)).toHaveText("Sürgős");
  await expect(page.locator(".admin-collection li").first()).toHaveAttribute(
    "data-testid",
    `admin-approvals-list-item-${id}`,
  );
  await axe(page, "approvals list with an urgent request");
  await page.goto(`/admin/jovahagyasok/${id}`);
  await expect(page.getByTestId("admin-approval-urgent")).toHaveText("Sürgős");
  await axe(page, "urgent approval detail");

  await startTaskIn(49);
  await page.goto("/admin/jovahagyasok");
  await expect(page.getByTestId(`admin-approvals-list-item-${id}`)).toBeVisible();
  await expect(page.getByTestId(`admin-approvals-urgent-${id}`)).toHaveCount(0);
  await page.goto(`/admin/jovahagyasok/${id}`);
  await expect(page.getByTestId("admin-approval-urgent")).toHaveCount(0);

  // Started a minute ago: the request has expired and is not offered for a decision, urgent or not.
  await startTaskIn(-1 / 60);
  await page.goto("/admin/jovahagyasok");
  await expect(page.getByTestId(`admin-approvals-urgent-${id}`)).toHaveCount(0);
  await expect(page.getByTestId(`admin-approvals-list-item-${id}`)).toHaveCount(0);
});

/** Removes a family through the screens and moves its archiving 31 days back, so it is a lifecycle candidate. */
async function archivedLongAgo(page: Page, key: string) {
  const family = world().id(key);
  await page.goto(`/admin/nyilvantartasok/${family}/eltavolitas`);
  await page.getByTestId("admin-family-remove-form-submit-button").click();
  await expect(page.getByTestId("admin-removal-success")).toBeVisible();
  await sql(`update families set archived_at = now() - interval '31 days' where id = $1`, [family]);
  const [row] = await sql<{ display_name: string }>(
    `select display_name from families where id = $1`,
    [family],
  );
  return { id: family, name: row!.display_name };
}

test("@a11y QA-36-06 the run's result stays after the family leaves the list, and a repeat says it already happened", async ({
  page,
  browser,
  baseURL,
}) => {
  await signInAs(page, world().account("super-admin"));
  const family = await archivedLongAgo(page, "family:2");

  // A second tab opened on the same list holds the same request: sending it later is a repeat.
  const other = await browser.newContext({ baseURL });
  const second = await other.newPage();
  try {
    await signInAs(second, world().account("super-admin"));
    await second.goto("/admin/adatvedelem");
    await expect(second.getByTestId(`admin-lifecycle-run-${family.id}`)).toBeVisible();

    await page.goto("/admin/adatvedelem");
    const form = page.getByTestId(`admin-lifecycle-run-${family.id}`);
    const outcome = (await form.getByRole("button").innerText()).startsWith("Törlés")
      ? "törölve"
      : "anonimizálva";
    await page.getByTestId(`admin-lifecycle-confirm-${family.id}`).check();
    await page.getByTestId(`admin-lifecycle-run-${family.id}-submit-button`).click();

    const message = page.getByTestId("admin-lifecycle-result-message");
    await expect(message).toHaveText(`${family.name}: ${outcome}`);
    await expect(page.getByTestId(`admin-lifecycle-${family.id}`)).toHaveCount(0);
    await expect(page.getByTestId("admin-lifecycle-result")).toHaveAttribute("role", "status");
    // Still there a moment later, with the family gone from the list.
    await page.waitForTimeout(500);
    await expect(message).toHaveText(`${family.name}: ${outcome}`);
    await axe(page, "data protection result");

    await second.getByTestId(`admin-lifecycle-confirm-${family.id}`).check();
    await second.getByTestId(`admin-lifecycle-run-${family.id}-submit-button`).click();
    const repeat = second.getByTestId("admin-lifecycle-result-message");
    await expect(repeat).toContainText("A művelet már megtörtént.");
    if (outcome === "törölve") await expect(repeat).not.toContainText(family.name);
  } finally {
    await other.close();
  }
});
