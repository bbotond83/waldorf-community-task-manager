import type { AdminAccess } from "./admin-client.ts";
import type { EventEmitter } from "./events.ts";

/**
 * The server's half of erasing a removed member's sign-in address (data safety U2; BR5.3, BR5.4; security-design.md
 * R1 to R3, P4). The database has already put a placeholder address on the account and listed one pending erasure per
 * sign-in user; this runner deletes each sign-in user through the admin access and tells the database the answer.
 *
 * One user at a time, inside a time budget: once the budget is used, the rest stay pending with no attempt, and the
 * data protection page lists them for a retry. Only ids leave this module; never an address.
 */
export type ErasureTarget = Readonly<{ erasureId: string; userId: string }>;

export type ErasureSummary = Readonly<{ erased: number; pending: number }>;

/** The time the runner may spend after a command before it leaves the rest pending (NFR: 20 seconds). */
export const ERASURE_BUDGET_MS = 20_000;

export interface ErasureDependencies {
  readonly admin: AdminAccess;
  readonly events: EventEmitter;
  readonly now?: () => number;
  readonly budgetMs?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads the erasure list of an admin-access answer (`[{erasure_id, user_id}]`, the acceptance at a different address).
 * An entry of another shape is left out: it stays pending in the database and the data protection page lists it.
 */
export function erasureTargets(value: unknown): ErasureTarget[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const { erasure_id: erasureId, user_id: userId } = entry as Record<string, unknown>;
    return typeof erasureId === "string" &&
      UUID.test(erasureId) &&
      typeof userId === "string" &&
      UUID.test(userId)
      ? [{ erasureId, userId }]
      : [];
  });
}

/** How one deletion answer is recorded: done, or failed with its kind and the service's status. */
type Recorded =
  { done: true } | { done: false; kind: "unavailable" | "rejected"; status: number | null };

async function deleteOne(admin: AdminAccess, userId: string): Promise<Recorded> {
  const deleted = await admin.deleteUser(userId);
  if (deleted.ok) return { done: true };
  // A user that no longer exists has been deleted already (a retry after a lost answer).
  if (deleted.kind === "rejected" && deleted.status === 404) return { done: true };
  if (deleted.kind === "rejected") return { done: false, kind: "rejected", status: deleted.status };
  return { done: false, kind: "unavailable", status: null };
}

/** Tells the database the answer; true only when the database recorded the erasure as done. */
async function record(
  admin: AdminAccess,
  target: ErasureTarget,
  recorded: Recorded,
): Promise<boolean> {
  const answer = recorded.done
    ? await admin.callFunction("erasure_done", { p_erasure_id: target.erasureId })
    : await admin.callFunction("erasure_failed", {
        p_erasure_id: target.erasureId,
        p_kind: recorded.kind,
        p_status: recorded.status,
      });
  if (!answer.ok || answer.value.state !== "success") return false;
  // A late failure for an erasure that is already done answers "done": it is erased.
  return recorded.done || answer.value.code === "done";
}

export async function runErasures(
  targets: readonly ErasureTarget[],
  dependencies: ErasureDependencies,
): Promise<ErasureSummary> {
  const now = dependencies.now ?? (() => Date.now());
  const budget = dependencies.budgetMs ?? ERASURE_BUDGET_MS;
  const started = now();
  let erased = 0;
  let pending = 0;
  for (const [index, target] of targets.entries()) {
    if (now() - started >= budget) {
      // The budget is used: the rest stay pending with no attempt.
      pending += targets.length - index;
      break;
    }
    const recorded = await deleteOne(dependencies.admin, target.userId);
    const done = await record(dependencies.admin, target, recorded);
    if (done) {
      erased += 1;
      dependencies.events.emit("erasure_done", { account: target.userId });
    } else {
      pending += 1;
      dependencies.events.emit(
        "erasure_failed",
        { account: target.userId },
        recorded.done ? "not_recorded" : recorded.kind,
      );
    }
  }
  return { erased, pending };
}
