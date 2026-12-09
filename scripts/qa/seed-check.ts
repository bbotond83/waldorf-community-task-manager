/** Fewest active families the independent suite's list checks need. */
export const MIN_ACTIVE_FAMILIES = 20;

/**
 * The large seed plan starts on a fixed date and changes over on another one
 * (`startsOn` and the changeover in `scripts/db/seed/data.ts`), so a published week in the
 * future exists only inside this window.
 */
export const SEED_PLAN_WINDOW = "2026-09-01 to the 2027-07-01 changeover";

/** The small part of a Postgres client this needs; `pg.Client` satisfies it. */
export interface RowClient {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/**
 * Checks that a freshly seeded QA schema holds what the independent suite needs:
 * enough active families, and an active assignment for parent-1's family on a published
 * rota week that starts in the future (the condition `complete-routes.spec.ts` looks up).
 * Throws a message that says what is missing. The schema name comes from the QA
 * configuration, never from input.
 */
export async function checkSeedData(
  client: RowClient,
  schema: string,
  parentEmail: string,
): Promise<{ activeFamilies: number }> {
  const families = await client.query(
    `select count(*)::int as n from ${schema}.families where status = 'active'`,
  );
  const activeFamilies = Number(families.rows[0]?.n ?? 0);
  if (activeFamilies < MIN_ACTIVE_FAMILIES) {
    throw new Error(
      `QA_SEED_DATA_MISSING: ${activeFamilies} active families after seeding, ` +
        `the independent suite needs at least ${MIN_ACTIVE_FAMILIES}`,
    );
  }
  const week = await client.query(
    `select t.id from ${schema}.parents p
       join ${schema}.accounts ac on ac.id = p.account_id
       join ${schema}.assignments a on a.family_id = p.family_id and a.status = 'active'
       join ${schema}.tasks t on t.id = a.task_id and t.origin_kind = 'rota_week' and t.starts_at > now()
       join ${schema}.rota_weeks w on w.id = t.origin_id
       join ${schema}.rota_plans rp on rp.id = w.plan_id and rp.status = 'published'
      where ac.email = $1 limit 1`,
    [parentEmail],
  );
  if (week.rows.length === 0) {
    throw new Error(
      "QA_SEED_DATA_MISSING: parent-1's family has no active assignment on a published rota " +
        `week in the future. The seed plan only covers ${SEED_PLAN_WINDOW}; if today is outside it, ` +
        "the seed dates need moving.",
    );
  }
  return { activeFamilies };
}
