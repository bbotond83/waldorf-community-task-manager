import { expect, test, type Page } from "@playwright/test";
import { bindSchema, openDatabase } from "../database/stack-support.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * U4 FR9 (BR2.1, BR2.4, BR2.5): screenshots for the owner of who sees a sign-up note and a checklist claim note, on the
 * event page, as an allowed reader (the writer's own family, the event's coordinator) and as a not-allowed reader
 * (another family). No screen changed except the hint text. It does nothing unless `NOTES_SCREENSHOTS` names the folder
 * to write to. Every shot first checks that the page is the intended one and not an error, denied or not-found page.
 * All names and notes are invented.
 */
const FOLDER = process.env.NOTES_SCREENSHOTS;
test.skip(!FOLDER, "set NOTES_SCREENSHOTS to a folder to take the screenshots");

const world = bindSeededSchema();

const SIGNUP_NOTE = "Hozok egy takarót";
const CLAIM_NOTE = "Hozok hosszabbítót";

async function shoot(page: Page, name: string, expectHeading: string | RegExp) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForLoadState("networkidle");
  const heading = await page.locator("h1").first().innerText();
  expect(heading, `${name}: the page is the intended one`).toMatch(expectHeading);
  const body = await page.locator("body").innerText();
  expect(body, `${name}: no error or denied page`).not.toMatch(
    /Nincs jogosultság|Hiba történt|nem érhető el|nem kezelheted|This page could not be found|Application error|Internal Server Error/,
  );
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${FOLDER}/${name}.png`, fullPage: true });
}

function inDays(days: number, hour: number): string {
  const date = new Date(Date.now() + days * 24 * 3600 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hour)}:00`;
}

test("screenshots of private sign-up and claim notes", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "one browser is enough for the pictures");

  // The coordinator of the first group makes a group event with a checklist from a template.
  await signInAs(page, world().account("group-admin-1"));
  await page.goto("/szulo/esemenyek/uj");
  await page.getByTestId("event-title-input").fill("Őszi nagytakarítás");
  await page.getByTestId("event-group-select").selectOption({ label: "Játszókert" });
  await page.getByTestId("event-starts-at-input").fill(inDays(25, 9));
  await page.getByTestId("event-ends-at-input").fill(inDays(25, 15));
  await page.getByTestId("event-location-input").fill("Iskolaudvar és kiskert");
  await page.getByTestId("event-template-select").selectOption({ label: "Hajó javítás" });
  await page.getByTestId("event-core-form-submit-button").click();
  await expect(page.getByTestId("checklist-editor-page")).toBeVisible();
  await page.getByTestId("checklist-back-link").click();
  await expect(page.getByTestId("event-checklist")).toBeVisible();
  const eventUrl = page.url();

  // The first family signs up with a note and takes a task; the claim note is written as the schema owner, because the
  // claim form has no note field.
  await signInAs(page, world().account("parent-1"));
  await page.goto(eventUrl);
  await page.getByTestId("event-signup-note-input").fill(SIGNUP_NOTE);
  await expect(
    page.getByText(/csak a családod, az esemény szervezői és az adminisztrátor látja/),
  ).toBeVisible();
  await shoot(page, "1-jelentkezes-tajekoztato", /Őszi nagytakarítás/);
  await page.getByTestId("event-signup-form-submit-button").click();
  await expect(page.locator('[data-testid^="event-own-signup-"]').first()).toBeVisible();
  await page
    .locator('[data-testid^="checklist-claim-"][data-testid$="-submit-button"]')
    .first()
    .click();
  await expect(page.locator('[data-testid^="checklist-withdraw-"]').first()).toBeVisible();
  const db = await openDatabase();
  try {
    await bindSchema(db, world().schema);
    const eventId = new URL(eventUrl).pathname.split("/").filter(Boolean).at(-1);
    await db.query("update checklist_claims set note = $2 where event_id = $1", [
      eventId,
      CLAIM_NOTE,
    ]);
  } finally {
    await db.end();
  }

  // Allowed: the writer's own family and the event's coordinator see both notes.
  await page.goto(eventUrl);
  await expect(page.getByText(SIGNUP_NOTE).first()).toBeVisible();
  await expect(page.getByText(CLAIM_NOTE).first()).toBeVisible();
  await shoot(page, "2-sajat-csalad-latja", /Őszi nagytakarítás/);
  await signInAs(page, world().account("group-admin-1"));
  await page.goto(eventUrl);
  await expect(page.getByText(SIGNUP_NOTE).first()).toBeVisible();
  await expect(page.getByText(CLAIM_NOTE).first()).toBeVisible();
  await shoot(page, "3-koordinator-latja", /Őszi nagytakarítás/);

  // Not allowed: another family sees the names and the taken place, with no note and no trace of one.
  await signInAs(page, world().account("parent-2"));
  await page.goto(eventUrl);
  await expect(page.getByTestId("event-checklist")).toBeVisible();
  await expect(page.getByText(SIGNUP_NOTE)).toHaveCount(0);
  await expect(page.getByText(CLAIM_NOTE)).toHaveCount(0);
  await shoot(page, "4-masik-csalad-nem-latja", /Őszi nagytakarítás/);
});
