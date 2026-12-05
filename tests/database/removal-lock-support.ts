import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import type pg from "pg";
import {
  callFunction,
  FAMILY_1,
  FAMILY_2,
  nextKey,
  ORGANIZATION,
  PARENT_ROW_F1,
  PARENT_ROW_F2,
  uuid,
} from "./directory-support.ts";
import { callAndHold, type Result } from "./removal-support.ts";

/**
 * Helpers of the U1 tests (removal races and lock order). Every overlap is forced (NFR2): a third connection holds
 * one row so that a command stops between two of its own locks, or one command keeps its transaction open while the
 * second one starts, and only then the first one commits. Nothing here leaves the order to chance. All data is invented.
 */

export type Settled<T> = PromiseSettledResult<T>;
export type DbError = Error & { code?: string; detail?: string; where?: string };

/** A command to run as a signed-in account; the values are read when it starts, as an open screen would send them. */
export type Command = { account: string; sql: string; values: () => Promise<unknown[]> };

/** The value of a settled call; a database error (a deadlock, a lock timeout) rethrows, so it fails the test. */
export function valueOf<T>(result: Settled<T>): T {
  if (result.status === "rejected") throw result.reason;
  return result.value;
}

/** The database error code of a settled call that failed, else undefined. */
export const errorCodeOf = (result: Settled<unknown>): string | undefined =>
  result.status === "rejected" ? (result.reason as DbError).code : undefined;

/** True when the session of this connection waits on a lock right now. */
export async function isWaiting(observer: pg.Client, blocked: pg.Client): Promise<boolean> {
  const pid = (blocked as unknown as { processID: number }).processID;
  const result = await observer.query(
    "select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'",
    [pid],
  );
  return Boolean(result.rowCount);
}

/** A started call: its outcome (never rejects) and whether it waited for a lock before it ended. */
export type Started<T> = { outcome: Promise<Settled<T>>; waited: boolean };

/**
 * Starts a call and returns once it waits on a lock or has ended, whichever comes first. With `mustWait` it fails
 * when the call ended without waiting (the order the test depends on did not happen).
 */
export async function start<T>(
  observer: pg.Client,
  blocked: pg.Client,
  send: () => Promise<T>,
  mustWait = true,
): Promise<Started<T>> {
  let ended = false;
  const outcome = Promise.allSettled([send()]).then(([result]) => {
    ended = true;
    return result!;
  });
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    if (ended) {
      assert.equal(mustWait, false, "the call ended without waiting for a lock");
      return { outcome, waited: false };
    }
    if (await isWaiting(observer, blocked)) return { outcome, waited: true };
    await sleep(5);
  }
  assert.fail("the call neither waited for a lock nor ended");
}

/** Holds rows from a third connection (it needs the schema on its search path); `release` lets them go. */
export async function holdRows(holder: pg.Client, lockSql: string, values: unknown[] = []) {
  await holder.query("begin");
  await holder.query(lockSql, values);
  return { release: () => holder.query("rollback") };
}

/**
 * Runs a command on one connection and keeps its transaction open (the locks stay), starts the other command on a
 * second connection, waits until that one waits for a lock or answers, then commits the first. Returns both answers
 * and whether the second had to wait. A database error of the second command rejects here and fails the test: a
 * deadlock (40P01) and a raw refusal both mean the fix is incomplete.
 */
export async function crossing(
  context: { schema: string; observer: pg.Client; first: pg.Client; second: pg.Client },
  held: Command,
  other: Command,
): Promise<{ first: Result; second: Result; waited: boolean }> {
  const { schema, observer, first, second } = context;
  const heldValues = await held.values();
  const otherValues = await other.values();
  const heldResult = await callAndHold(first, schema, held.account, held.sql, heldValues);
  const pending = await start(
    observer,
    second,
    () => callFunction(second, schema, other.account, other.sql, otherValues),
    false,
  );
  await first.query("commit");
  return { first: heldResult, second: valueOf(await pending.outcome), waited: pending.waited };
}

/** The same two commands in the other order: the removal (or whatever `held` is) commits before `other` starts. */
export async function afterwards(
  context: { schema: string; first: pg.Client; second: pg.Client },
  held: Command,
  other: Command,
): Promise<{ first: Result; second: Result }> {
  const { schema, first, second } = context;
  const heldValues = await held.values();
  const otherValues = await other.values();
  const heldResult = await callAndHold(first, schema, held.account, held.sql, heldValues);
  await first.query("commit");
  const otherResult = await callFunction(second, schema, other.account, other.sql, otherValues);
  return { first: heldResult, second: otherResult };
}

/** The families, requests and places of the 20-request removal fixture. */
export const FIXTURE_REQUESTS = 20;
const FIXTURE_FIRST_DUTY = 7000;

/**
 * Opens `count` swap and cancellation requests that involve the first family, as the schema owner: even numbers are
 * swaps between a place of the first family and a place of the second family, odd numbers are cancellation requests
 * on a place of the first family. Every duty is a manual duty ten days or more ahead, so each request is open and
 * valid for a removal to end. Returns the ids of the requests.
 */
export async function openRequestsFixture(
  db: pg.Client,
  count: number = FIXTURE_REQUESTS,
): Promise<string[]> {
  const ids: string[] = [];
  for (let n = 0; n < count; n += 1) {
    const base = FIXTURE_FIRST_DUTY + n * 10;
    const sourceTask = uuid(base);
    const targetTask = uuid(base + 1);
    const sourcePlace = uuid(base + 2);
    const targetPlace = uuid(base + 3);
    const request = uuid(base + 4);
    const isSwap = n % 2 === 0;
    const duty = (id: string, title: string) =>
      db.query(
        `insert into tasks (id, organization_id, title, capacity, starts_at, ends_at, location)
         values ($1, $2, $3, 1, now() + interval '11 days' + ($4 || ' minutes')::interval,
                 now() + interval '11 days 2 hours' + ($4 || ' minutes')::interval, 'Udvar')`,
        [id, ORGANIZATION, title, String(n)],
      );
    await duty(sourceTask, `Kérés ${n} forrás`);
    await db.query(
      `insert into assignments (id, organization_id, task_id, family_id, parent_id, source, status)
       values ($1, $2, $3, $4, $5, 'admin_assign', $6)`,
      [
        sourcePlace,
        ORGANIZATION,
        sourceTask,
        FAMILY_1,
        PARENT_ROW_F1,
        isSwap ? "swap_pending" : "cancellation_pending",
      ],
    );
    if (isSwap) {
      await duty(targetTask, `Kérés ${n} cél`);
      await db.query(
        `insert into assignments (id, organization_id, task_id, family_id, parent_id, source, status)
         values ($1, $2, $3, $4, $5, 'admin_assign', 'swap_pending')`,
        [targetPlace, ORGANIZATION, targetTask, FAMILY_2, PARENT_ROW_F2],
      );
      await db.query(
        `insert into change_requests (id, organization_id, assignment_id, target_assignment_id, kind,
           requested_by_parent_id, source_task_id, source_assignment_version, target_task_id,
           target_assignment_version, source_confirmed, target_confirmed, source_family_id, target_family_id)
         values ($1, $2, $3, $4, 'swap', $5, $6, 1, $7, 1, true, false, $8, $9)`,
        [
          request,
          ORGANIZATION,
          sourcePlace,
          targetPlace,
          PARENT_ROW_F1,
          sourceTask,
          targetTask,
          FAMILY_1,
          FAMILY_2,
        ],
      );
    } else {
      await db.query(
        `insert into change_requests (id, organization_id, assignment_id, kind, requested_by_parent_id,
           source_task_id, source_assignment_version, source_family_id)
         values ($1, $2, $3, 'cancellation', $4, $5, 1, $6)`,
        [request, ORGANIZATION, sourcePlace, PARENT_ROW_F1, sourceTask, FAMILY_1],
      );
    }
    ids.push(request);
  }
  return ids;
}

/** How many open requests involve the family (the removal must leave none). */
export async function openRequestsOf(db: pg.Client, family: string): Promise<number> {
  const result = await db.query(
    "select count(*)::int as n from change_requests where status = 'open' and (source_family_id = $1 or target_family_id = $1)",
    [family],
  );
  return result.rows[0].n as number;
}

/** A unique idempotency key for a test call. */
export const key = (label: string): string => nextKey(label);
