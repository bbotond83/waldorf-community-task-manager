import { expect, test, type Page } from "@playwright/test";
import { bindSchema, openDatabase } from "../database/stack-support.ts";
import { removeFamily } from "./support/removal.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Takes the screenshots of the screens the QA-36 database fixes changed, for the owner's review (team practice: owner
 * review, no automatic picture comparison): the duty detail with a disabled sign-up and its reason, and the archived
 * family past the 30-day restore window. It does nothing unless `QA36_SCREENSHOTS` names the folder to write to. Every
 * shot first checks that the page is the intended one and not an error, denied or not-found page. Data is the seed's
 * invented data in this project's worker schema.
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

test("screenshots of the QA-36 database fixes", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "one browser is enough for the pictures");
  const task = world().id("task:2:1");
  await sql(
    `update tasks set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour' where id = $1`,
    [task],
  );
  const [row] = await sql("select title from tasks where id = $1", [task]);

  await signInAs(page, world().account("parent-1"));
  await page.goto(`/szulo/feladatok/${task}`);
  await shoot(page, "5-feladat-jelentkezes-lezarva", "signup-blocked-button", String(row!.title));

  const family = world().id("family:1");
  await signInAs(page, world().account("super-admin"));
  await page.setViewportSize({ width: 1280, height: 900 });
  await removeFamily(page, family);
  await sql(`update families set archived_at = now() - interval '721 hours' where id = $1`, [
    family,
  ]);
  await page.goto(`/admin/archivum/${family}`);
  await shoot(
    page,
    "6-archivum-visszaallitasi-ido-lejart",
    "admin-restore-window-passed",
    "Archivált elem",
  );
});
