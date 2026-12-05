import "server-only";

import type { ErasureTargetModel } from "../../../src/application/index.ts";
import { ERASURE_TEXTS } from "../../../src/data/copy.ts";
import { type ErasureSummary, runErasures } from "../../../src/identity/erasures.ts";
import { getIdentityRuntime } from "../../../src/identity/runtime.ts";

/**
 * Deletes the sign-in users a committed command answered (data safety U2; BR5.3, BR5.4). It runs after the database
 * answer, so a failure never undoes the command: the database already put a placeholder address on the account and
 * keeps the erasure pending for the data protection page. Without a sign-in setup nothing is attempted and every
 * erasure stays pending. The server log holds a code and a count only.
 */
export async function runPendingErasures(
  targets: readonly ErasureTargetModel[] | undefined,
): Promise<ErasureSummary> {
  const list = targets ?? [];
  if (!list.length) return { erased: 0, pending: 0 };
  try {
    const runtime = getIdentityRuntime();
    return await runErasures(list, { admin: runtime.admin, events: runtime.events });
  } catch {
    console.error("erasure run failed", { code: "ERASURE_RUN_FAILED", count: list.length });
    return { erased: 0, pending: list.length };
  }
}

/** The success message, followed by how many addresses are not erased yet when any is pending (BR5.7). */
export function withErasureNotice(message: string, summary: ErasureSummary): string {
  return summary.pending ? `${message} ${ERASURE_TEXTS.pendingNotice(summary.pending)}` : message;
}
