import type {
  DomainOutcome,
  ErasureRetryModel,
  ErasureTargetModel,
  PendingErasureListModel,
  PendingErasureModel,
} from "../application/index.ts";
import { malformedResponse } from "./errors.ts";
import type { DataGateway } from "./gateway.ts";
import { type Payload, payloadText } from "./payload.ts";
import { toItemsOutcome, toOutcome } from "./results.ts";
import { asRow, asRows, integer, isUuid, oneOf, optionalText, text, type Row } from "./values.ts";

/**
 * The pending erasures of removed members' sign-in users (data safety U2; BR5.3, BR5.4, BR5.7). The database keeps one
 * row per sign-in user still to delete; these readers carry ids, reasons, dates, counts and failure kinds only, never an
 * address, a name or a family.
 */
const REASONS = [
  "family_anonymised",
  "family_deleted",
  "parent_removed",
  "account_replaced",
] as const;
const FAILURES = ["unavailable", "rejected"] as const;

/**
 * Reads the erasure list of a command's answer (`[{erasure_id, user_id}]`). A missing list is none, so an answer stored
 * before this change reads the same; anything of another shape is a malformed answer.
 */
export function toErasureTargets(value: unknown): readonly ErasureTargetModel[] {
  if (value === undefined || value === null) return Object.freeze([]);
  return Object.freeze(
    asRows(value).map((row) => {
      const erasureId = text(row, "erasure_id");
      const userId = text(row, "user_id");
      if (!isUuid(erasureId) || !isUuid(userId)) throw malformedResponse();
      return Object.freeze({ erasureId, userId });
    }),
  );
}

function optionalInteger(row: Row, key: string): number | null {
  return row[key] === null || row[key] === undefined ? null : integer(row, key);
}

function toPendingErasure(row: Row): PendingErasureModel {
  const neverFailed = row.last_failure === null || row.last_failure === undefined;
  return Object.freeze({
    erasureId: text(row, "erasure_id"),
    reason: oneOf(row, "reason", REASONS),
    createdAt: text(row, "created_at"),
    attempts: integer(row, "attempts"),
    lastAttemptAt: optionalText(row, "last_attempt_at") ?? null,
    lastFailure: neverFailed ? null : oneOf(row, "last_failure", FAILURES),
    lastStatus: optionalInteger(row, "last_status"),
  });
}

/** lifecycle.erasures: the community's pending erasures, oldest first; none is the empty state. */
export async function listErasures(
  gateway: DataGateway,
): Promise<DomainOutcome<PendingErasureListModel>> {
  const envelope = await gateway.call("erasure_list", {});
  return toItemsOutcome(envelope, (rows) =>
    Object.freeze({ items: Object.freeze(rows.map(toPendingErasure)) }),
  );
}

/**
 * lifecycle.retry: `id` is the erasure. The database answers the sign-in user to delete while the erasure is pending,
 * or that it is done (also for another community's erasure, which reads like a missing one).
 */
export async function retryErasure(
  gateway: DataGateway,
  call: Readonly<{ payload: Payload; idempotencyKey?: string }>,
): Promise<DomainOutcome<ErasureRetryModel>> {
  const id = payloadText(call.payload, "id") ?? "";
  if (!isUuid(id)) return { state: "denied" };
  const key = call.idempotencyKey ?? "";
  const envelope = await gateway.call(
    "erasure_retry_start",
    { p_idempotency_key: key, p_erasure_id: id },
    key,
  );
  return toOutcome(envelope, (result) => {
    if (result.done === true) return Object.freeze({ target: null });
    const userId = text(asRow(result), "user_id");
    if (!isUuid(userId)) throw malformedResponse();
    return Object.freeze({ target: Object.freeze({ erasureId: id, userId }) });
  });
}
