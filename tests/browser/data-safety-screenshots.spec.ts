import { expect, test, type Page } from "@playwright/test";
import { bindSchema, openDatabase } from "../database/stack-support.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Takes the screenshots of the data safety U2 screens for the owner's review (team practice: owner review, no automatic
 * picture comparison): the family removal confirmation and result, the restore summary, the family's parents panel with
 * the new-invitation note, and the data protection page without and with pending sign-in erasures. It does nothing
 * unless `DATA_SAFETY_SCREENSHOTS` names the folder to write to. Every shot first checks that the page is the intended
 * one and not an error, denied or not-found page. The pending erasures are made through the owner connection in the
 * project's own seeded worker schema; every record is invented.
 */
const FOLDER = process.env.DATA_SAFETY_SCREENSHOTS;
test.skip(!FOLDER, "set DATA_SAFETY_SCREENSHOTS to a folder to take the screenshots");

const world = bindSeededSchema();

/** Markers of an error, denied or not-found page. The pending-erasure texts say "nem sikerült" on purpose. */
const ERROR_PAGE =
  /Nincs jogosultság|Hiba történt|This page could not be found|Application error|Internal Server Error/;

async function shoot(page: Page, name: string, ready: string, heading?: string) {
  await expect(page.getByTestId(ready)).toBeVisible();
  const expected = heading ?? (await page.locator("h1").first().innerText());
  for (const width of [390, 1280] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.waitForLoadState("networkidle");
    await expect(page.locator("h1").first()).toHaveText(expected);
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

/** Two pending erasures of seeded parent accounts: one never tried, one failed twice with the service unavailable. */
async function makePendingErasures(): Promise<void> {
  const db = await openDatabase();
  try {
    await bindSchema(db, world().schema);
    await db.query(
      `insert into sign_in_erasures (organization_id, account_id, reason, created_at)
       select organization_id, id, 'family_deleted', now() - interval '1 day' from accounts where id = $1`,
      [world().account("parent-2").id],
    );
    await db.query(
      `insert into sign_in_erasures (organization_id, account_id, reason, attempts, last_attempt_at, last_failure)
       select organization_id, id, 'parent_removed', 2, now() - interval '1 hour', 'unavailable'
         from accounts where id = $1`,
      [world().account("parent-3").id],
    );
  } finally {
    await db.end();
  }
}

test("screenshots of the data safety screens", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "one browser is enough for the pictures");
  await signInAs(page, world().account("super-admin"));

  await page.goto("/admin/adatvedelem");
  await shoot(page, "1-adatvedelem-ures", "admin-erasure-empty", "Adat-életciklus");

  const family = world().id("family:1");
  await page.goto(`/admin/nyilvantartasok/${family}/eltavolitas`);
  await shoot(page, "2-csalad-megerosites", "admin-family-remove-form", "Család eltávolítása");

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByTestId("admin-family-remove-form-submit-button").click();
  await expect(page.getByTestId("admin-removal-success")).toBeVisible();
  await shoot(page, "3-eltavolitas-eredmenye", "admin-removal-success", "Az eltávolítás eredménye");

  await page.goto(`/admin/archivum/${family}`);
  await shoot(page, "4-visszaallitas-osszegzes", "admin-family-restore-summary");

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByTestId("admin-record-restore-form-submit-button").click();
  await expect
    .poll(async () => {
      await page.goto(`/admin/nyilvantartasok/${family}`);
      return page.getByTestId("admin-family-remove-link").count();
    })
    .toBe(1);
  await shoot(page, "5-visszaallitva-uj-meghivo", "admin-parents-reinvite-note");

  await makePendingErasures();
  await page.goto("/admin/adatvedelem");
  await shoot(page, "6-adatvedelem-fuggo-torlesek", "admin-erasure-list", "Adat-életciklus");
});
