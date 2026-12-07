"use server";

import { revalidatePath } from "next/cache";
import type { ApplicationResult } from "../../src/application/index.ts";
import type { AdminActionState } from "./actions.ts";
import { mapApplicationResult } from "./_lib/action-state.ts";
import { resolveAdminFacade } from "./_lib/facade.ts";
import { resolveAdminSession } from "./_lib/session.ts";
import { runPendingErasures, withErasureNotice } from "./_lib/erasures.ts";
import { ERASURE_TEXTS, LIFECYCLE_TEXTS } from "../../src/data/copy.ts";

export async function retryReminderAction(
  _: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const boundary = await resolveBoundary();
  if (!boundary.ok) return boundary.state;
  const result = await boundary.facade.reminders.retry(boundary.session.applicationSession, {
    scope: boundary.session.scope,
    id: text(formData, "targetId"),
    expectedVersion: number(formData, "expectedVersion"),
    idempotencyKey: text(formData, "idempotencyKey"),
    payload: {
      kind: text(formData, "kind"),
      targetType: text(formData, "targetType"),
      expected: expectedDeliveries(text(formData, "expected")),
    },
  });
  // No revalidation here: the page would redraw without the restarted group and the success message would go with it.
  // The list is up to date on the next visit.
  return mapAdvancedResult(result, "Az újrapróbálás elindult.");
}

/** The (delivery id, try count) list the screen showed, read back from its hidden field; anything else reads as none. */
function expectedDeliveries(raw: string): { id: string; tryCount: number }[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry: unknown) => {
      if (!entry || typeof entry !== "object") return [];
      const { id, tryCount } = entry as { id?: unknown; tryCount?: unknown };
      return typeof id === "string" && typeof tryCount === "number" ? [{ id, tryCount }] : [];
    });
  } catch {
    return [];
  }
}

export async function updateGrantAction(
  _: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const boundary = await resolveBoundary();
  if (!boundary.ok) return boundary.state;
  const result = await boundary.facade.governance.updateGrant(boundary.session.applicationSession, {
    scope: boundary.session.scope,
    id: text(formData, "grantId"),
    expectedVersion: number(formData, "expectedVersion"),
    idempotencyKey: text(formData, "idempotencyKey"),
    payload: {},
  });
  return mapAdvancedResult(
    result,
    "A jogosultság visszavonva; a következő kérés már újraellenőriz.",
  );
}

export async function runLifecycleAction(
  _: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const boundary = await resolveBoundary();
  if (!boundary.ok) return boundary.state;
  const result = await boundary.facade.lifecycle.run(boundary.session.applicationSession, {
    scope: boundary.session.scope,
    id: text(formData, "familyId"),
    expectedVersion: number(formData, "expectedVersion"),
    idempotencyKey: text(formData, "idempotencyKey"),
    payload: {
      confirmed: text(formData, "confirmed"),
      expectedOutcome: text(formData, "expectedOutcome"),
    },
  });
  // Data safety U2 (BR5.1, BR5.3): the parents' sign-in users are deleted after the database answer.
  const erasures = await runPendingErasures(
    result.state === "success" ? result.data.erasures : undefined,
  );
  revalidatePath("/admin/adatvedelem");
  const mapped = mapAdvancedResult(
    result,
    result.state === "success"
      ? lifecycleResultText(
          result.data.state === "deleted" ? "deleted" : "anonymized",
          result.data.replayed === true,
          familyNameOf(formData),
        )
      : LIFECYCLE_TEXTS.success.anonymized,
  );
  if (mapped.state === "retryable" || mapped.state === "terminal") {
    // Data safety U3 (BR8.1): the run may or may not have finished, so this never says that nothing changed. The log
    // holds the operation, the code and the request key only.
    console.error("lifecycle run failed", {
      operation: "lifecycle.run",
      code: result.code,
      requestId: text(formData, "idempotencyKey"),
    });
    return { ...mapped, message: LIFECYCLE_TEXTS.unknown };
  }
  if (mapped.state !== "success" || result.state !== "success") return mapped;
  return {
    ...mapped,
    outcome: result.data.replayed ? "replayed" : result.data.state,
    ...(mapped.message ? { message: withErasureNotice(mapped.message, erasures) } : {}),
  };
}

/**
 * The result line of a lifecycle run (QA-36-06). The family name is the one the screen showed, sent with the form; it is
 * shown once in the answer and stored nowhere. A repeat after a deletion names no family, because its data is gone.
 */
function lifecycleResultText(
  outcome: "deleted" | "anonymized",
  replayed: boolean,
  familyName: string | undefined,
): string {
  if (replayed) {
    return outcome === "deleted"
      ? LIFECYCLE_TEXTS.replayed.deleted
      : LIFECYCLE_TEXTS.replayed.anonymized(familyName);
  }
  return familyName ? LIFECYCLE_TEXTS.done[outcome](familyName) : LIFECYCLE_TEXTS.success[outcome];
}

/** The family name the form carried, trimmed and capped like a display name; empty means none. */
function familyNameOf(formData: FormData): string | undefined {
  const name = text(formData, "familyName").trim().slice(0, 200);
  return name === "" ? undefined : name;
}

/**
 * Retries one pending erasure (data safety U2, BR5.4): the database answers the sign-in user while the erasure is
 * pending, the server deletes it and tells the database. The answer says erased or still pending.
 */
export async function retryErasureAction(
  _: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const boundary = await resolveBoundary();
  if (!boundary.ok) return boundary.state;
  const result = await boundary.facade.lifecycle.retryErasure(boundary.session.applicationSession, {
    scope: boundary.session.scope,
    id: text(formData, "erasureId"),
    expectedVersion: 1,
    idempotencyKey: text(formData, "idempotencyKey"),
  });
  if (result.state !== "success") return mapAdvancedResult(result, ERASURE_TEXTS.retryErased);
  const target = result.data.target;
  const summary = target ? await runPendingErasures([target]) : { erased: 0, pending: 0 };
  revalidatePath("/admin/adatvedelem");
  return summary.pending
    ? { state: "conflict", code: "ERASURE_PENDING", message: ERASURE_TEXTS.retryPending }
    : { state: "success", code: "ERASURE_DONE", message: ERASURE_TEXTS.retryErased };
}

export async function saveAdvancedSettingsAction(
  _: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const recipientId = text(formData, "recipientId");
  if (!recipientId) return fieldError("recipientId", "Válasszon engedélyezett címzetti kört.");
  const boundary = await resolveBoundary();
  if (!boundary.ok) return boundary.state;
  const result = await boundary.facade.settings.save(boundary.session.applicationSession, {
    scope: boundary.session.scope,
    id: "advanced-settings",
    expectedVersion: number(formData, "expectedVersion"),
    idempotencyKey: text(formData, "idempotencyKey"),
    payload: { recipientId, remindersEnabled: text(formData, "remindersEnabled") },
  });
  revalidatePath("/admin/beallitasok");
  return mapAdvancedResult(result, "A megengedett beállítások mentése sikerült.");
}

const FINGERPRINT_KEY_REFUSAL =
  "A titkos kulcs hiányzik, vagy nem egyezik a korábban rögzítettel, ezért nem történt semmi.";

function mapAdvancedResult<T>(
  result: ApplicationResult<T>,
  successMessage: string,
): AdminActionState {
  const mapped = mapApplicationResult(result, successMessage);
  const messages: Record<string, string> = {
    REMINDER_NOT_RETRYABLE: "Ehhez nincs már sikertelen e-mail.",
    REMINDER_TOO_LARGE:
      "Ebben a csoportban túl sok a sikertelen e-mail az egyszeri újrapróbáláshoz (legfeljebb 5000).",
    REMINDER_STALE: "A lista időközben megváltozott; töltse be újra az oldalt.",
    GRANT_SELF_LOCKOUT: "Saját hozzáférését ebben a műveletben nem vonhatja vissza.",
    GRANT_LAST_SUPER_ADMIN: "Az utolsó szuperadminisztrátor nem távolítható el.",
    GRANT_STALE: "A jogosultság verziója megváltozott.",
    LIFECYCLE_BLOCKED: "A jelöltet megőrzési szabály blokkolja.",
    LIFECYCLE_STALE: "A jelölt állapota megváltozott.",
    // Data safety U3 (BR5.3): the outcome differs from the one the screen showed, so nothing happened.
    LIFECYCLE_OUTCOME_CHANGED: LIFECYCLE_TEXTS.outcomeChanged,
    LIFECYCLE_OUTCOME_CHANGED_DELETED: LIFECYCLE_TEXTS.outcomeChangedTo.deleted,
    LIFECYCLE_OUTCOME_CHANGED_ANONYMIZED: LIFECYCLE_TEXTS.outcomeChangedTo.anonymized,
    // Data safety U2 (BR3.2): no usable fingerprint key, so nothing happened.
    FINGERPRINT_KEY_MISSING: FINGERPRINT_KEY_REFUSAL,
    FINGERPRINT_KEY_MISMATCH: FINGERPRINT_KEY_REFUSAL,
    SETTINGS_RECIPIENT_INVALID: "A címzetti kör nem engedélyezett.",
    SETTINGS_STALE: "A beállítások időközben megváltoztak.",
  };
  const own = Object.hasOwn(messages, result.code) ? messages[result.code] : undefined;
  return { ...mapped, message: own ?? mapped.message };
}

async function resolveBoundary() {
  const [session, facade] = await Promise.all([resolveAdminSession(), resolveAdminFacade()]);
  if (session.state !== "success" || !facade)
    return {
      ok: false as const,
      state: { state: "denied", message: "Nincs jogosultság" } as AdminActionState,
    };
  return { ok: true as const, session: session.data, facade };
}

function fieldError(field: string, message: string): AdminActionState {
  return {
    state: "validation",
    message: "Ellenőrizze a megadott adatokat.",
    fieldErrors: { [field]: message },
  };
}
function text(formData: FormData, field: string): string {
  const value = formData.get(field);
  return typeof value === "string" ? value : "";
}
function number(formData: FormData, field: string): number {
  return Number(formData.get(field));
}
