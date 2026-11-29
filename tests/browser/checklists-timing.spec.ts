import { expect, test, type Page } from "@playwright/test";
import { resetSchema } from "../../scripts/db/reset.ts";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import { defaultCommandDeps } from "../../scripts/db/seed-support.ts";
import { buildSeedPlan, seedAccount, seedId } from "../../scripts/db/seed/index.ts";
import {
  BIG_CLEANING,
  BIG_CLEANING_ORGANISER_TASKS,
  BIG_CLEANING_PARENT_TASKS,
  BIG_CLEANING_SECTIONS,
  BIG_CLEANING_TASKS,
  buildBigCleaning,
  EVENT_NOTICES,
  EVENT_ROLES,
  payloadOf,
  readTemplate,
  timingCall,
  type BigCleaningWorld,
  type TemplatePayload,
} from "../database/checklist-timing-support.ts";
import { nextKey } from "../database/directory-support.ts";
import { bindSchema, openDatabase } from "../database/stack-support.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Times the checklist screens on the 30-family set (U11, each under 2 seconds): the event page with a full big-cleaning
 * list as a parent and as a super admin (NFR9.5), and the templates list and the big-cleaning template editor as a super
 * admin and, for a group's own copy of the template, as that group's coordinator (NFR9.6). The event, its list and the
 * coordinator's copy are made in this project's own schema (see `checklist-timing-support.ts`). Each measurement waits
 * for the real rows or the filled editor and asserts them, so an error or empty page cannot pass. It does nothing unless
 * `CHECKLIST_TIMING` is set, so ordinary runs never fill the schema with the large set.
 */
test.skip(
  !process.env.CHECKLIST_TIMING,
  "set CHECKLIST_TIMING=1 to time the checklist screens on the 30-family set",
);

const LIMIT_MS = 2000;
const LOADS = 3;
const COPY_NAME = "Csoportos nagytakarítás";
/** The starting templates the seed installs; the coordinator's copy is one more. */
const STARTING_TEMPLATES = 10;

const world = bindSeededSchema({ seed: false });
let built: BigCleaningWorld;
let original: TemplatePayload;
let groupTemplate = "";

test.beforeAll(async () => {
  const schema = world().schema;
  await resetSchema({ ...defaultCommandDeps(), log: () => undefined }, { schema });
  await seedSchema({ ...defaultSeedDeps(), log: () => undefined }, { schema, size: "large" });
  const db = await openDatabase();
  try {
    await bindSchema(db, schema);
    built = await buildBigCleaning(db, schema);
    // The coordinator of group 1 keeps the group's own copy of the big-cleaning template.
    const coordinator = buildSeedPlan(schema, "large").accounts.find(
      (account) => account.tag === "group-admin-1",
    )!.id;
    original = payloadOf(await readTemplate(db, schema, built.superAdmin, built.template));
    const saved = await timingCall(db, schema, coordinator, "template_save($1, $2::jsonb)", [
      nextKey("group-copy"),
      JSON.stringify({ ...original, name: COPY_NAME, working_group_id: seedId(schema, "group:1") }),
    ]);
    expect(saved.state, JSON.stringify(saved)).toBe("success");
    groupTemplate = saved.reference as string;
    await db.query("analyze");
  } finally {
    await db.end();
  }
});

/**
 * The slowest of three loads, so one cold start does not hide a slow page. The clock runs until `ready` has finished
 * waiting for the page's real content; `assertContent` then checks that content, outside the clock, on every load.
 */
async function slowest(
  page: Page,
  path: string,
  ready: () => Promise<unknown>,
  assertContent: () => Promise<void>,
): Promise<number> {
  let worst = 0;
  for (let run = 0; run < LOADS; run += 1) {
    const started = Date.now();
    await page.goto(path, { waitUntil: "load" });
    await ready();
    worst = Math.max(worst, Date.now() - started);
    await assertContent();
  }
  return worst;
}

interface EventView {
  sections: number;
  tasks: number;
  claims: number;
  done: number;
  organiserMarks: number;
}

/** The event page: the whole list as this reader sees it, with the other parts of the page. */
function eventPage(page: Page, path: string, view: EventView): Promise<number> {
  const tasks = page.locator("li.checklist-task");
  return slowest(
    page,
    path,
    () => tasks.nth(view.tasks - 1).waitFor(),
    async () => {
      await expect(page.locator(".checklist-section")).toHaveCount(view.sections);
      await expect(tasks).toHaveCount(view.tasks);
      await expect(page.locator('[data-testid^="checklist-claim-row-"]')).toHaveCount(view.claims);
      await expect(page.locator('li.checklist-task[data-done="yes"]')).toHaveCount(view.done);
      await expect(page.getByText("Csak a szervezők látják")).toHaveCount(view.organiserMarks);
      await expect(page.getByTestId("event-notices").locator("li")).toHaveCount(EVENT_NOTICES);
      await expect(page.locator('[data-testid="event-roles"] > div')).toHaveCount(EVENT_ROLES);
      await expect(page.getByTestId("event-signups").locator("li")).toHaveCount(
        built.parents.length,
      );
      await expect(page.locator('li[data-testid^="event-offer-"]')).toHaveCount(
        built.parents.length,
      );
    },
  );
}

/** A templates list with exactly the given number of rows, the named template among them. */
function templateList(page: Page, path: string, rows: number, name: string): Promise<number> {
  const items = page.locator('li[data-testid^="template-row-"]');
  return slowest(
    page,
    path,
    () => items.nth(rows - 1).waitFor(),
    async () => {
      await expect(items).toHaveCount(rows);
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    },
  );
}

/** The editor of the big-cleaning template, filled with every section and task. */
function templateEditor(page: Page, path: string, name: string): Promise<number> {
  const titles = page.locator('input[data-testid^="template-task-title-"]');
  const lastSection = original.sections.at(-1)!;
  return slowest(
    page,
    path,
    () => titles.nth(BIG_CLEANING_TASKS - 1).waitFor(),
    async () => {
      await expect(titles).toHaveCount(BIG_CLEANING_TASKS);
      await expect(page.locator('input[data-testid^="template-section-title-"]')).toHaveCount(
        BIG_CLEANING_SECTIONS,
      );
      await expect(page.getByTestId("template-name-input")).toHaveValue(name);
      await expect(titles.first()).toHaveValue(original.sections[0]!.tasks[0]!.title);
      await expect(titles.last()).toHaveValue(lastSection.tasks.at(-1)!.title);
    },
  );
}

test("the big-cleaning event page, the templates lists and the template editors on the 30-family set", async ({
  page,
}) => {
  const schema = world().schema;
  const account = (tag: string) => seedAccount(schema, tag, "large");
  const group = seedId(schema, "group:1");
  const results: Record<string, number> = {};

  await signInAs(page, account("parent-1"));
  results["parent-event"] = await eventPage(page, `/szulo/esemenyek/${built.event}`, {
    sections: BIG_CLEANING_SECTIONS - 1,
    tasks: BIG_CLEANING_PARENT_TASKS,
    claims: built.parentClaims,
    done: built.parentDone,
    organiserMarks: 0,
  });

  await signInAs(page, account("super-admin"));
  results["admin-event"] = await eventPage(page, `/admin/esemenyek/${built.event}`, {
    sections: BIG_CLEANING_SECTIONS,
    tasks: BIG_CLEANING_PARENT_TASKS + BIG_CLEANING_ORGANISER_TASKS,
    claims: built.claims,
    done: built.done,
    organiserMarks: 1,
  });
  results["admin-templates"] = await templateList(
    page,
    "/admin/sablonok",
    STARTING_TEMPLATES + 1,
    BIG_CLEANING,
  );
  results["admin-editor"] = await templateEditor(
    page,
    `/admin/sablonok/${built.template}`,
    BIG_CLEANING,
  );

  await signInAs(page, account("group-admin-1"));
  results["coordinator-templates"] = await templateList(
    page,
    `/szulo/munkacsoportok/${group}/sablonok`,
    1,
    COPY_NAME,
  );
  results["coordinator-editor"] = await templateEditor(
    page,
    `/szulo/munkacsoportok/${group}/sablonok/${groupTemplate}`,
    COPY_NAME,
  );

  console.log(`CHECKLIST_TIMING ${JSON.stringify(results)}`);
  expect(Object.keys(results)).toHaveLength(6);
  for (const [name, ms] of Object.entries(results)) {
    expect(ms, name).toBeLessThan(LIMIT_MS);
  }
});
