import { defaultCommandDeps } from "../../../scripts/db/seed-support.ts";
import { loadToolingSettings, type SqlClient } from "../../../scripts/db/common.ts";
import { connectLocalStack, resolveSeedSchema } from "../../../scripts/db/local-guard.ts";
import { connectPostgres } from "../../../scripts/db/postgres.ts";
import { moveSeedYearAroundToday } from "../../database/swaps-timing-year.ts";

/**
 * The seed has a fixed school year, and the app's server keeps the real clock. A spec that needs weeks, weekend picks
 * or slots still ahead calls this after seeding: it moves the year in the spec's own seeded copy so that this week is
 * its thirteenth week, on whatever day the spec runs. The seed files stay as they are.
 */
export async function moveSeededYearToToday(schema: string): Promise<void> {
  await onTestCopy(schema, async (client) => {
    await moveSeedYearAroundToday(client);
  });
}

/**
 * The same move for a copy seeded with a published rota. The seed made the water week's duties for the dates it had
 * before the move, so they are made again, with the database's own function, for the window the seed uses: from four
 * weeks back to two weeks ahead.
 */
export async function moveSeededYearAndWaterDutiesToToday(schema: string): Promise<void> {
  await onTestCopy(schema, async (client) => {
    await moveSeedYearAroundToday(client);
    await client.query(
      `delete from recurring_occurrences o using recurring_schedules s
        where s.id = o.schedule_id and s.interval_kind = 'rota_weeks'`,
    );
    await client.query(
      `select recurring_create_occurrences(s.id, school_today() - 28, school_today() + 14)
         from recurring_schedules s where s.interval_kind = 'rota_weeks' and s.is_active`,
    );
    const { rows } = await client.query(
      "select count(*)::int as n from recurring_occurrences where rota_week_id is not null",
    );
    if (Number(rows[0]?.n) < 1) throw new Error("BROWSER_SEED_YEAR: no water-week duty was made");
  });
}

/** Runs as the schema owner on one worker copy of the local stack, never on the app's own data. */
async function onTestCopy(
  schema: string,
  work: (client: SqlClient) => Promise<void>,
): Promise<void> {
  if (!/^worker_[1-4]$/.test(resolveSeedSchema(schema))) {
    throw new Error(`BROWSER_SEED_YEAR: "${schema}" is not a worker copy; nothing was changed`);
  }
  const client = await connectLocalStack(
    loadToolingSettings(defaultCommandDeps()),
    connectPostgres,
  );
  try {
    await client.query(`set search_path to "${schema}", pg_catalog`);
    await work(client);
  } finally {
    await client.end();
  }
}
