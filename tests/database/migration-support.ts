import assert from "node:assert/strict";
import type pg from "pg";
import { ORGANIZATION, SUPER_ADMIN } from "./directory-support.ts";
import { asFamilySourceKey, TEST_CHECK_VALUE } from "./fingerprint-support.ts";
import { asServiceRole, callAs } from "./identity-support.ts";
import { familyVersion, parentVersion, type Result, waitUntilBlocked } from "./removal-support.ts";
import { asActor, failureOf } from "./stack-support.ts";

/** Helpers of the tests of the one-off load functions (U15; C17). Every record here is invented. */

/**
 * The database tests run in `worker_3` and in `public`. Setting a suite up empties its schema, so on a computer whose
 * default schema must be kept, run these files with `--test-name-pattern="in worker_3"`.
 */
export type LoadFunction = "migration_load_family" | "migration_load_todo" | "migration_load_book";

/** One load call as the service role (or another actor, for the refusal tests). */
export function loadAs(
  db: pg.Client,
  schema: string,
  name: LoadFunction,
  source: string | null,
  payload: unknown,
  {
    actor = asServiceRole,
    organization = ORGANIZATION as string | null,
    checkValue = TEST_CHECK_VALUE as string | null,
  } = {},
): Promise<Result> {
  // U2: the family load takes the keyed source key and the key's check value (BR1.4, BR2.2).
  if (name === "migration_load_family") {
    return callAs(db, schema, actor, `${name}($1, $2, $3::jsonb, $4)`, [
      asFamilySourceKey(source),
      organization,
      JSON.stringify(payload),
      checkValue,
    ]) as Promise<Result>;
  }
  return callAs(db, schema, actor, `${name}($1, $2, $3::jsonb)`, [
    source,
    organization,
    JSON.stringify(payload),
  ]) as Promise<Result>;
}

/** The family load's SQL and values for a held or refused call (U2: keyed source key and check value). */
export const familyLoadCall = (
  source: string,
  payload: unknown,
  organization: string = ORGANIZATION,
  checkValue: string = TEST_CHECK_VALUE,
) => ({
  sql: "migration_load_family($1, $2, $3::jsonb, $4)",
  values: [asFamilySourceKey(source), organization, JSON.stringify(payload), checkValue],
});

/** Every signed-in account given, and an anonymous caller, are refused the call by the database's rights. */
export async function assertServiceOnly(
  db: pg.Client,
  schema: string,
  accounts: readonly string[],
  sql: string,
  values: readonly unknown[],
): Promise<void> {
  const actors = [
    ...accounts.map((account) => ({ role: "authenticated" as const, account })),
    { role: "anon" as const },
  ];
  for (const actor of actors) {
    const failure = await failureOf(() =>
      asActor(db, schema, actor, () => db.query(`select ${sql}`, [...values])),
    );
    assert.equal(failure?.code, "42501", JSON.stringify(actor));
  }
}

/** Starts a service-role transaction, runs one call and leaves the transaction, and so its locks, open. */
export async function serviceCallAndHold(
  db: pg.Client,
  schema: string,
  sql: string,
  values: readonly unknown[],
): Promise<Result> {
  await db.query("begin");
  await db.query(`set local search_path to "${schema}", pg_catalog`);
  await db.query("set local role service_role");
  const result = await db.query(`select (${sql}) as result`, [...values]);
  return result.rows[0].result as Result;
}

/**
 * The second of two people at once: starts `second` while the first connection still holds its open transaction, waits
 * until the second one waits for a lock, then commits the first and returns what the second saw.
 */
export async function afterWaiting<T>(
  observer: pg.Client,
  holder: pg.Client,
  waiter: pg.Client,
  second: () => Promise<T>,
): Promise<T> {
  const pending = second();
  // Keeps a failure of the waiting call from being unhandled while the holder is still busy.
  pending.catch(() => undefined);
  await waitUntilBlocked(observer, waiter);
  await holder.query("commit");
  return pending;
}

export type RemovalKind = "family" | "parent";

/** The signed-in removal command for a family or one parent, with a fresh key and the current version. */
export async function removalCall(
  db: pg.Client,
  kind: RemovalKind,
  id: string,
  key: string,
): Promise<{ account: string; sql: string; values: unknown[] }> {
  const version = kind === "family" ? await familyVersion(db, id) : await parentVersion(db, id);
  return {
    account: SUPER_ADMIN,
    sql: kind === "family" ? "family_archive($1, $2, $3)" : "parent_remove($1, $2, $3)",
    values: [key, id, version],
  };
}

export const rowCount = async (db: pg.Client, table: string, where = "true"): Promise<number> =>
  (await db.query(`select count(*)::int as n from ${table} where ${where}`)).rows[0].n as number;
