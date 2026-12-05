import { type Answer, LoaderFailure } from "./loader.ts";
import { FIELD_NAMES, type FieldName, ROW_REASONS, type RowReason } from "./report.ts";

/** What a load function's answer means for the report (BR180.12, BR180.13). It is pure. */
export type Outcome =
  | {
      readonly kind: "loaded" | "already" | "changed";
      /** The stored record, when the answer names it. */
      readonly reference: string | null;
    }
  | {
      readonly kind: "refused";
      readonly field?: FieldName;
      readonly reason: RowReason;
    };

const knownField = (field: string | undefined): { field?: FieldName } =>
  field === undefined
    ? {}
    : { field: FIELD_NAMES.find((name) => name === field) ?? "unknown_field" };

/** The refusal in the report's own fixed words; nothing else of the answer is kept. */
function refusal({ code, field, reason }: Answer): Outcome {
  const named = knownField(field);
  if (code === "field_invalid") {
    return {
      kind: "refused",
      ...named,
      reason: ROW_REASONS.find((known) => known === reason) ?? "invalid",
    };
  }
  const known: Record<string, RowReason> = {
    EMAIL_INVALID: "invalid",
    EMAIL_UNAVAILABLE: "email_unavailable",
    request_invalid: "request_invalid",
    family_blocked: "family_blocked",
  };
  const mapped = code !== null && Object.hasOwn(known, code) ? known[code] : undefined;
  return { kind: "refused", ...named, reason: mapped ?? "refused" };
}

/**
 * Reads a load answer. A repeated key answers "success, replayed"; a loaded family whose details differ answers
 * "conflict" with its identifier. A state that a load never answers means the database is not behaving as expected,
 * and stops the run.
 */
export function loadOutcome(answer: Answer): Outcome {
  const { state, reference, code } = answer;
  // The key was checked before the first family, so a mismatch here means it changed under the run: stop.
  if (code === "FINGERPRINT_KEY_MISMATCH") throw new LoaderFailure("fingerprint_key_invalid");
  if (state === "success" && reference !== null) {
    return { kind: code === "replayed" ? "already" : "loaded", reference };
  }
  if (state === "conflict") {
    return code === "idempotency_key_reused" && reference !== null
      ? { kind: "changed", reference }
      : refusal(answer);
  }
  if (state === "validation") return refusal(answer);
  throw new LoaderFailure("database_failed");
}

/**
 * The database's key check (data safety U2, BR2.1): passes, or stops the run. A different key is `fingerprint_key_invalid`;
 * any other answer means the database is not behaving as expected.
 */
export function keyChecked(answer: Answer): void {
  if (answer.state === "success") return;
  if (answer.code === "FINGERPRINT_KEY_MISMATCH") {
    throw new LoaderFailure("fingerprint_key_invalid");
  }
  throw new LoaderFailure("database_failed");
}

/** The one parent a lookup found, or none. */
export function foundParent(answer: Answer): string | null {
  if (answer.state === "success") return answer.reference;
  // The lookup refuses only a request it cannot use, such as an empty name.
  if (answer.state === "validation") return null;
  throw new LoaderFailure("database_failed");
}
