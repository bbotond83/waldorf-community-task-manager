import type { AdminItemModel } from "./contracts.ts";

/** An open cancellation request is urgent while this much time or less is left until the duty starts (QA-36-04). */
export const URGENT_CANCELLATION_WINDOW_MS = 48 * 60 * 60 * 1000;

/** The Hungarian label of an urgent request, on the approvals list and the approval detail. */
export const URGENT_CANCELLATION_LABEL = "Sürgős";

/**
 * Whether an open cancellation request is urgent at `now`: the duty has not started yet and at most 48 hours are left
 * (exactly 48 hours counts). Urgency depends on the time left now, not on when the request was sent. A missing or
 * unreadable start time is never urgent, and a duty that has started is expired, not urgent.
 */
export function isUrgentCancellation(taskStartsAt: string | undefined, now: Date): boolean {
  if (!taskStartsAt) return false;
  const startsAt = Date.parse(taskStartsAt);
  if (Number.isNaN(startsAt)) return false;
  const left = startsAt - now.getTime();
  return left > 0 && left <= URGENT_CANCELLATION_WINDOW_MS;
}

/** Whether an approval item is an undecided request that is urgent at `now`; decided requests are never urgent. */
export function isUrgentApproval(item: AdminItemModel, now: Date): boolean {
  return item.state === "pending" && isUrgentCancellation(item.approval?.taskStartsAt, now);
}

/**
 * Puts the urgent approval items first and keeps the given order inside the urgent and the other group (the database
 * order, newest first).
 */
export function sortUrgentFirst(
  items: readonly AdminItemModel[],
  now: Date,
): readonly AdminItemModel[] {
  const urgent = items.filter((item) => isUrgentApproval(item, now));
  const others = items.filter((item) => !isUrgentApproval(item, now));
  return [...urgent, ...others];
}
