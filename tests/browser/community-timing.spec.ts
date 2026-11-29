import { expect, test, type Page } from "@playwright/test";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import { seedAccount } from "../../scripts/db/seed/index.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Times the four community pages named in NFR9.1 on the 30-family set (under 2 seconds each): the working-group list
 * and the duty list as a parent, the unfiltered schedule as a teacher and the task list as a super admin. It does
 * nothing unless `COMMUNITY_TIMING` is set, so the ordinary runs never fill the schema with the large set.
 */
test.skip(
  !process.env.COMMUNITY_TIMING,
  "set COMMUNITY_TIMING=1 to time the community pages on the 30-family set",
);

const world = bindSeededSchema({ seed: false });

test.beforeAll(async () => {
  const schema = world().schema;
  await seedSchema({ ...defaultSeedDeps(), log: () => undefined }, { schema, size: "large" });
});

/**
 * The slowest of three loads, so one cold start does not hide a slow page. The clock runs until the first entry of the
 * page's list shows: an empty or error state has no such entry, so it can never count as a fast load. Every entry of
 * these lists is a link, and a link query skips the layout (table or cards) that is hidden at the current width.
 */
async function slowest(page: Page, path: string, list: string): Promise<number> {
  let worst = 0;
  for (let run = 0; run < 3; run += 1) {
    const started = Date.now();
    await page.goto(path, { waitUntil: "load" });
    await page.getByTestId(list).first().getByRole("link").first().waitFor();
    worst = Math.max(worst, Date.now() - started);
  }
  return worst;
}

test("the NFR9.1 community pages on the 30-family set", async ({ page }) => {
  const schema = world().schema;
  const account = (tag: string) => seedAccount(schema, tag, "large");
  const results: Record<string, number> = {};

  await signInAs(page, account("parent-1"));
  results["parent-groups"] = await slowest(page, "/szulo/munkacsoportok", "workgroup-list");
  results["parent-duties"] = await slowest(page, "/szulo/feladatok", "duty-list");

  await signInAs(page, account("teacher-1"));
  results["teacher-schedule"] = await slowest(
    page,
    "/teacher/schedule",
    "teacher-schedule-collection",
  );

  await signInAs(page, account("super-admin"));
  results["admin-tasks"] = await slowest(page, "/admin/feladatok", "admin-tasks-list");

  console.log(`COMMUNITY_TIMING ${JSON.stringify(results)}`);
  for (const [name, ms] of Object.entries(results)) {
    expect(ms, name).toBeLessThan(2000);
  }
});
