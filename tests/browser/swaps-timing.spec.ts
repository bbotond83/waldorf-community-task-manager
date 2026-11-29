import { expect, test, type Locator, type Page } from "@playwright/test";
import { loadToolingSettings } from "../../scripts/db/common.ts";
import { connectLocalStack } from "../../scripts/db/local-guard.ts";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import { defaultCommandDeps } from "../../scripts/db/seed-support.ts";
import { seedAccount, seedId } from "../../scripts/db/seed/index.ts";
import { prepareSwapTimingYear } from "../database/swaps-timing-year.ts";
import { bindSeededSchema, signInAs } from "./support/seeded-schema.ts";

/**
 * Times the parent's swaps page and the administrator's swap list on the 30-family set (NFR9.1: under 2 seconds each).
 * The large seed's 200 past requests are all cancellations, so this spec adds 200 invented ended swaps to its own
 * schema, each with the first family on one side: both pages then show as many entries as their read returns at most
 * (100 for a family, 200 for the administrator). The parent's page shows the newest 100, which here are all invented
 * ended swaps: no open request with its answer or withdraw buttons is on the timed page. The seeded school year is
 * moved in this schema so that it is running on any day. The spec does nothing unless `SWAP_TIMING` is set, so the
 * ordinary runs never fill the schema with the large set.
 */
test.skip(
  !process.env.SWAP_TIMING,
  "set SWAP_TIMING=1 to time the swap pages on the 30-family set",
);

const LIMIT_MS = 2000;
const RUNS = 5;
const ENDED_SWAPS = 200;
/** The most entries `swap_incoming` and `swap_list` return. */
const PARENT_ENTRIES = 100;
const ADMIN_ENTRIES = 200;

const world = bindSeededSchema({ seed: false });

test.beforeAll(async () => {
  const schema = world().schema;
  await seedSchema({ ...defaultSeedDeps(), log: () => undefined }, { schema, size: "large" });
  await prepareData(schema);
});

/**
 * Prepares the dates, then writes invented ended swaps as the schema owner, between future places of the first family and of other families, in
 * every ended state in turn; every other one is addressed to the first family. An applied one holds the places' current
 * versions, so the administrator's list shows it with its reverse form.
 */
async function prepareData(schema: string): Promise<void> {
  const deps = defaultCommandDeps();
  const client = await connectLocalStack(loadToolingSettings(deps), deps.connect);
  try {
    await client.query(`set search_path to "${schema}", pg_catalog`);
    await prepareSwapTimingYear(client, (line) => console.log(`SWAP_TIMING ${line}`));
    await client.query(
      `with places as (
         select a.id, a.task_id, a.family_id, a.version, a.organization_id, a.family_id = $1::uuid as own,
                row_number() over (partition by a.family_id = $1::uuid order by t.starts_at, a.id) - 1 as n,
                count(*) over (partition by a.family_id = $1::uuid) as total
           from assignments a
           join tasks t on t.id = a.task_id
          where a.status = 'active' and t.status = 'open' and t.starts_at > now() and t.origin_kind <> 'weekend_slot'
       ), ended(position, status, ended_reason) as (
         values (0, 'applied', null), (1, 'rejected', 'declined'), (2, 'withdrawn', 'withdrawn_by_requester'),
                (3, 'expired', 'earlier_duty_started'), (4, 'cancelled', 'duty_reassigned'), (5, 'reversed', null)
       ), pairs as (
         select g, e.status, e.ended_reason,
                case when g % 2 = 0 then mine.id else theirs.id end as source_id,
                case when g % 2 = 0 then theirs.id else mine.id end as target_id
           from generate_series(0, $2::integer - 1) g
           join ended e on e.position = g % 6
           join places mine on mine.own and mine.n = g % mine.total
           join places theirs on not theirs.own and theirs.n = g % theirs.total
       )
       insert into change_requests (organization_id, assignment_id, target_assignment_id, kind, status, ended_reason,
                                    reason, source_task_id, source_assignment_version, target_task_id,
                                    target_assignment_version, source_family_id, target_family_id, source_confirmed,
                                    target_confirmed, applied_source_version, applied_target_version, decided_at)
       select s.organization_id, s.id, t.id, 'swap', p.status, p.ended_reason, 'Régi csere', s.task_id, s.version,
              t.task_id, t.version, s.family_id, t.family_id, true, p.status in ('applied', 'reversed'),
              case when p.status in ('applied', 'reversed') then s.version end,
              case when p.status in ('applied', 'reversed') then t.version end,
              case when p.status = 'reversed' then now() end
         from pairs p
         join places s on s.id = p.source_id
         join places t on t.id = p.target_id
        order by p.g`,
      [seedId(schema, "family:1"), ENDED_SWAPS],
    );
    const added = await client.query(
      "select count(*)::int as n from change_requests where kind = 'swap' and reason = 'Régi csere'",
    );
    expect(added.rows[0]?.n, "invented ended swaps").toBe(ENDED_SWAPS);
    await client.query("analyze change_requests");
  } finally {
    await client.end();
  }
}

/**
 * One warm-up, then five measured loads. The clock runs until the first entry of the list shows: an empty or error
 * state has no entry, so it can never count as a fast load. The number of entries is checked after every load.
 */
async function timed(
  page: Page,
  name: string,
  path: string,
  entries: Locator,
  expected: number,
): Promise<void> {
  const times: number[] = [];
  for (let run = 0; run <= RUNS; run += 1) {
    const started = Date.now();
    await page.goto(path, { waitUntil: "load" });
    await entries.first().waitFor();
    const elapsed = Date.now() - started;
    await expect(entries, `${name}: entries`).toHaveCount(expected);
    if (run > 0) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(RUNS / 2)]!;
  console.log(
    `SWAP_TIMING ${JSON.stringify({ page: name, entries: expected, medianMs: median, worstMs: times[RUNS - 1], runsMs: times })}`,
  );
  expect(times).toHaveLength(RUNS);
  expect(times[RUNS - 1]!, `${name}: worst of ${RUNS} loads`).toBeLessThan(LIMIT_MS);
}

test("the parent's swaps page and the administrator's swap list on the 30-family set", async ({
  page,
}) => {
  const schema = world().schema;
  const account = (tag: string) => seedAccount(schema, tag, "large");

  await signInAs(page, account("parent-1"));
  const parentEntries = page.locator(
    ["incoming", "outgoing", "ended"]
      .map((section) => `[data-testid="swap-${section}-list"] > li`)
      .join(", "),
  );
  await timed(page, "parent swaps page", "/szulo/cserek", parentEntries, PARENT_ENTRIES);
  await expect(parentEntries.filter({ hasText: "Cserekérelem" }).first()).toBeVisible();

  await signInAs(page, account("super-admin"));
  await timed(
    page,
    "administrator swap list",
    "/admin/cserek",
    page.locator('[data-testid="admin-swaps-list"] > li'),
    ADMIN_ENTRIES,
  );
});
