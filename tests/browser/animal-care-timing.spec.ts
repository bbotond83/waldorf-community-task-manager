import { expect, test, type Page } from "@playwright/test";
import { loadToolingSettings } from "../../scripts/db/common.ts";
import { connectLocalStack } from "../../scripts/db/local-guard.ts";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import { defaultCommandDeps } from "../../scripts/db/seed-support.ts";
import { seedAccount, seedId } from "../../scripts/db/seed/index.ts";
import { prepareSwapTimingYear } from "../database/swaps-timing-year.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Times the animal-care sign-up page, the same page with the full fair-share list opened, and the information page on
 * the 30-family set (NFR9.1: under 2 seconds each). The seeded school year is moved in this schema so that it is
 * running on any day. The large seed holds only the six starting sections, several of them short, so this spec fills
 * every shorter one with invented text up to a few thousand characters, the size the performance requirements name.
 * The spec does nothing unless `ANIMAL_TIMING` is set, so the ordinary runs never fill the schema with the large set.
 */
test.skip(
  !process.env.ANIMAL_TIMING,
  "set ANIMAL_TIMING=1 to time the animal-care and information pages on the 30-family set",
);

const LIMIT_MS = 2000;
const RUNS = 5;
/** Two weeks on screen are ten weekdays, each with a morning and an afternoon slot. */
const SLOT_ROWS = 20;
const SECTIONS = 6;
const SECTION_TEXT_CHARACTERS = 4000;

const world = bindSeededSchema({ seed: false });
/** The families the fair-share read counts, read from the prepared schema. */
let families = 0;

test.beforeAll(async () => {
  const schema = world().schema;
  await seedSchema({ ...defaultSeedDeps(), log: () => undefined }, { schema, size: "large" });
  await prepareData(schema);
});

/** Prepares the dates and the section text as the schema owner, in this spec's schema only. */
async function prepareData(schema: string): Promise<void> {
  const deps = defaultCommandDeps();
  const client = await connectLocalStack(loadToolingSettings(deps), deps.connect);
  try {
    await client.query(`set search_path to "${schema}", pg_catalog`);
    await prepareSwapTimingYear(client, (line) => console.log(`ANIMAL_TIMING ${line}`));
    const lengths = async () =>
      (
        await client.query(
          "select key, char_length(body)::int as characters from info_sections order by position",
        )
      ).rows as { key: string; characters: number }[];
    const seeded = await lengths();
    await client.query(
      `update info_sections
          set body = body || (select string_agg(
                E'\\n\\n**Kitalált rész ' || n || E':** friss víz és takarmány minden alkalommal.\\n\\n- az itatók elmosása\\n- az ajtók ellenőrzése', '' order by n)
              from generate_series(1, (($1::integer - char_length(body)) / 100) + 1) n)
        where char_length(body) < $1::integer`,
      [SECTION_TEXT_CHARACTERS],
    );
    const filled = await lengths();
    expect(filled).toHaveLength(SECTIONS);
    for (const section of filled) {
      expect(section.characters, section.key).toBeGreaterThanOrEqual(SECTION_TEXT_CHARACTERS);
    }
    console.log(
      `ANIMAL_TIMING ${JSON.stringify({ sectionCharactersAsSeeded: seeded, sectionCharactersTimed: filled })}`,
    );
    const counted = await client.query(
      "select count(*)::int as n from animal_fair_share_figures($1)",
      [seedId(schema, "school-year")],
    );
    families = Number(counted.rows[0]?.n);
    expect(families, "families in the fair share").toBeGreaterThan(20);
    await client.query("analyze");
  } finally {
    await client.end();
  }
}

/**
 * One warm-up, then five measured loads. `load` ends when what the page is for shows: an empty or error page never
 * shows it, so it can never count as a fast load. `check` then asserts the counts on screen after every load.
 */
async function timed(
  page: Page,
  name: string,
  load: () => Promise<void>,
  check: () => Promise<void>,
  counts: () => Record<string, number>,
): Promise<void> {
  const times: number[] = [];
  for (let run = 0; run <= RUNS; run += 1) {
    // A blank page between runs: the next load starts from nothing, also when only the address's end would differ.
    await page.goto("about:blank");
    const started = Date.now();
    await load();
    const elapsed = Date.now() - started;
    await check();
    if (run > 0) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(RUNS / 2)]!;
  console.log(
    `ANIMAL_TIMING ${JSON.stringify({ page: name, ...counts(), medianMs: median, worstMs: times[RUNS - 1], runsMs: times })}`,
  );
  expect(times).toHaveLength(RUNS);
  expect(times[RUNS - 1]!, `${name}: worst of ${RUNS} loads`).toBeLessThan(LIMIT_MS);
}

test("the animal-care page, its full family list and the information page on the 30-family set", async ({
  page,
}) => {
  await signInAs(page, seedAccount(world().schema, "parent-1", "large"));

  const sharePanel = page.getByTestId("animal-fair-share");
  const slotRows = page.locator('[data-testid="animal-days"] .parent-animal-slot');
  const familyRows = page.getByTestId("animal-share-family");
  const openSignUpPage = async () => {
    await page.goto("/szulo/allatok", { waitUntil: "load" });
    await sharePanel.waitFor();
    await slotRows.first().waitFor();
  };
  const signUpPageShown = async () => {
    await expect(slotRows, "slot rows").toHaveCount(SLOT_ROWS);
    await expect(page.getByTestId("animal-share-mine")).toBeVisible();
    await expect(familyRows, "family rows").toHaveCount(families);
  };

  await timed(page, "animal-care sign-up page", openSignUpPage, signUpPageShown, () => ({
    slotRows: SLOT_ROWS,
  }));

  await timed(
    page,
    "animal-care sign-up page with the full family list opened",
    async () => {
      await openSignUpPage();
      await page.getByText("Minden család", { exact: true }).click();
      await familyRows.first().waitFor({ state: "visible" });
    },
    async () => {
      await signUpPageShown();
      await expect(familyRows.last()).toBeVisible();
    },
    () => ({ slotRows: SLOT_ROWS, familyRows: families }),
  );

  const sections = page.locator('[data-testid="info-list"] > details');
  await timed(
    page,
    "information page",
    async () => {
      await page.goto("/informacio", { waitUntil: "load" });
      await sections.first().waitFor();
    },
    async () => {
      await expect(sections, "sections").toHaveCount(SECTIONS);
      await expect(sections.locator(".info-summary")).toHaveCount(SECTIONS);
      await expect(sections.getByTestId("info-text")).toHaveCount(SECTIONS);
    },
    () => ({ sections: SECTIONS }),
  );
});
