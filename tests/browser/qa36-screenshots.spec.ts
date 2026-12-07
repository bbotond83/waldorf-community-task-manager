import { expect, test, type Page } from "@playwright/test";
import { bindSchema, openDatabase } from "../database/stack-support.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Takes the screenshots of the screens the QA-36 screen fixes changed, for the owner's review (team practice: owner
 * review, no automatic picture comparison): the optional cancellation reason, the approvals list with an urgent request,
 * the approval detail with the reason, and the data protection page with its result line. It does nothing unless
 * `QA36_SCREENSHOTS` names the folder to write to. Every shot first checks that the page is the intended one and not an
 * error, denied or not-found page. Data is the seed's invented data in this project's worker schema.
 */
const FOLDER = process.env.QA36_SCREENSHOTS;
test.skip(!FOLDER, "set QA36_SCREENSHOTS to a folder to take the screenshots");

const world = bindSeededSchema();

const ERROR_PAGE =
  /Nincs jogosultság|Hiba történt|This page could not be found|Application error|Internal Server Error/;

async function shoot(page: Page, name: string, ready: string, heading: string) {
  await expect(page.getByTestId(ready)).toBeVisible();
  for (const width of [390, 1280] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.waitForLoadState("networkidle");
    await expect(page.locator("h1").first()).toHaveText(heading);
    await expect(page.locator("main"), `${name}: no error or denied page`).not.toContainText(
      ERROR_PAGE,
    );
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${FOLDER}/${name}-${width === 390 ? "phone" : "desktop"}.png`,
      fullPage: true,
    });
  }
}

async function sql(text: string, params: unknown[] = []) {
  const db = await openDatabase();
  try {
    await bindSchema(db, world().schema);
    return (await db.query(text, params)).rows as Record<string, unknown>[];
  } finally {
    await db.end();
  }
}

test("screenshots of the QA-36 screen fixes", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "one browser is enough for the pictures");
  const task = world().id("task:1:1");

  await signInAs(page, world().account("parent-1"));
  await page.goto(`/szulo/feladatok/${task}/lemondas`);
  await shoot(
    page,
    "1-lemondas-indoklas-nem-kotelezo",
    "cancellation-reason-input",
    "Lemondási kérelem",
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByTestId("cancellation-reason-input").fill("Átmeneti akadály.");
  await page.getByTestId("cancellation-request-form-submit-button").click();
  await expect(page.getByTestId("cancellation-request-form-state-success")).toBeVisible();
  const [request] = await sql(
    `select id from change_requests where kind = 'cancellation' order by created_at desc limit 1`,
  );
  // The duty now starts in 20 hours, so the request is urgent.
  await sql(
    `update tasks set starts_at = now() + interval '20 hours', ends_at = now() + interval '21 hours' where id = $1`,
    [task],
  );

  await signInAs(page, world().account("super-admin"));
  await page.goto("/admin/jovahagyasok");
  await shoot(page, "2-jovahagyasok-surgos", "admin-approvals-list", "Jóváhagyások");
  await page.goto(`/admin/jovahagyasok/${String(request!.id)}`);
  await shoot(page, "3-kerelem-indoklassal", "admin-approval-reason", "Kérelem elbírálása");

  const family = world().id("family:2");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/admin/nyilvantartasok/${family}/eltavolitas`);
  await page.getByTestId("admin-family-remove-form-submit-button").click();
  await expect(page.getByTestId("admin-removal-success")).toBeVisible();
  await sql(`update families set archived_at = now() - interval '31 days' where id = $1`, [family]);
  await page.goto("/admin/adatvedelem");
  await page.getByTestId(`admin-lifecycle-confirm-${family}`).check();
  await page.getByTestId(`admin-lifecycle-run-${family}-submit-button`).click();
  await expect(page.getByTestId("admin-lifecycle-result-message")).toBeVisible();
  await shoot(page, "4-adatvedelem-eredmeny", "admin-lifecycle-result-message", "Adat-életciklus");
});
