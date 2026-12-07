import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { RUNTIME } from "../../../scripts/qa/cli.ts";

// Credentials are fixture inputs. Expected behavior below is independent of production COPY and policy helpers.
const actors = JSON.parse(readFileSync(join(RUNTIME, "actors.json"), "utf8")) as Record<
  string,
  { email: string; password: string }
>;

test("IQA-ENV-01: the isolated application offers a real sign-in screen", async ({ page }) => {
  const response = await page.goto("/bejelentkezes");
  expect(response?.status()).toBe(200);
  await expect(page.getByTestId("sign-in-email")).toBeVisible();
  await expect(page.getByTestId("sign-in-password")).toBeVisible();
});

test("IQA-ENV-02: a fictitious parent can sign in and sign out against the isolated Auth service", async ({
  page,
}) => {
  await page.goto("/bejelentkezes");
  const actor = actors["parent-1"]!;
  await page.getByTestId("sign-in-email").fill(actor.email);
  await page.getByTestId("sign-in-password").fill(actor.password);
  await page.getByTestId("sign-in-submit").click();
  await expect(page).toHaveURL(/\/szulo\/ertesitesek(?:\?|$)/);
  await expect(page.getByTestId("sign-out-button").first()).toBeVisible();
  await page.getByTestId("sign-out-button").first().click();
  await expect(page.getByTestId("sign-in-email")).toBeVisible();
  expect((await page.context().cookies()).some((cookie) => cookie.name === "wb_access")).toBe(
    false,
  );
});
