import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import type pg from "pg";
import { callAndHold, type Result } from "./removal-support.ts";

/**
 * Forced overlap of two calls (U5, NFR2): the first call runs inside an open transaction and keeps its locks, the second
 * call is sent on another connection and must be seen waiting on the first call's transaction, and only then does the
 * first call commit. The order of the two calls is therefore chosen by the test and never left to timing. Both orders
 * of a case are run by calling `forcedOverlap` twice with the two calls swapped.
 */
export type HeldCall = {
  account: string;
  /** A call such as `checklist_claim($1, $2, null, null)`; its values follow in `values`. */
  sql: string;
  values: readonly unknown[];
};

/** True when the waiter's statement waits on a lock and the holder's transaction is what blocks it. */
async function waitsOnHolder(
  observer: pg.Client,
  waiter: pg.Client,
  holder: pg.Client,
): Promise<boolean> {
  const waiterPid = (waiter as unknown as { processID: number }).processID;
  const holderPid = (holder as unknown as { processID: number }).processID;
  const result = await observer.query(
    "select wait_event_type = 'Lock' and $2::int = any (pg_blocking_pids($1::int)) as blocked from pg_stat_activity where pid = $1::int",
    [waiterPid, holderPid],
  );
  return result.rows[0]?.blocked === true;
}

/** The rows the first call must hold while the second call waits, named so that a failure says which lock was meant. */
export type NamedLock = {
  what: string;
  /** A `select ... for update nowait` of exactly those rows; it must fail while the first call holds them. */
  sql: string;
  values: readonly unknown[];
};

/** Fails unless another connection is refused the named rows at once, which proves the first call holds them. */
async function assertHeld(
  observer: pg.Client,
  schema: string,
  label: string,
  named: NamedLock,
): Promise<void> {
  let acquired = false;
  await observer.query("begin");
  try {
    await observer.query(`set local search_path to "${schema}", pg_catalog`);
    await observer.query(named.sql, [...named.values]);
    acquired = true;
  } catch (error) {
    // 55P03 is lock_not_available: the rows are held by the first call, as meant.
    if ((error as { code?: string }).code !== "55P03") throw error;
  } finally {
    await observer.query("rollback");
  }
  assert.equal(acquired, false, `${label}: the first call does not hold ${named.what}`);
}

export type Overlap<T> = {
  /** The envelope of the call that held its locks. */
  held: Result;
  /** What the second call answered, after the first one committed. */
  waited: T;
};

/**
 * Runs `hold` on the `holder` connection and keeps its transaction open, sends `send` (which must use the `waiter`
 * connection), waits until the waiter is blocked by the holder, then commits the holder and returns both answers.
 * `label` (rule, case and order) opens every failure message.
 */
export async function forcedOverlap<T>(options: {
  label: string;
  schema: string;
  observer: pg.Client;
  holder: pg.Client;
  waiter: pg.Client;
  hold: HeldCall;
  /** The lock the case is about; checked to be held by the first call before the second call is sent. */
  named: NamedLock[];
  send: () => Promise<T>;
}): Promise<Overlap<T>> {
  const { label, schema, observer, holder, waiter, hold, named, send } = options;
  const held = await callAndHold(holder, schema, hold.account, hold.sql, hold.values);
  try {
    for (const lock of named) await assertHeld(observer, schema, label, lock);
  } catch (error) {
    await holder.query("rollback");
    throw error;
  }
  let ended = false;
  const pending = Promise.allSettled([send()]).then(([settled]) => {
    ended = true;
    return settled!;
  });
  try {
    for (let attempt = 0; ; attempt += 1) {
      assert.equal(
        ended,
        false,
        `${label}: the second call ended without waiting on the first call's lock (first answered ${JSON.stringify(held)})`,
      );
      if (await waitsOnHolder(observer, waiter, holder)) break;
      assert.ok(attempt < 400, `${label}: the second call never waited on the first call's lock`);
      await sleep(25);
    }
    await holder.query("commit");
  } catch (error) {
    // Lets the locks go so that the waiting call ends and no connection is left blocked for the next case.
    await holder.query("rollback");
    await pending;
    throw error;
  }
  const settled = await pending;
  if (settled.status === "rejected") {
    throw new Error(`${label}: the second call failed with a database error`, {
      cause: settled.reason,
    });
  }
  return { held, waited: settled.value };
}
