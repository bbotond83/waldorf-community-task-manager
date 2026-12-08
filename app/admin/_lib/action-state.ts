import type { ApplicationResult } from "../../../src/application/index.ts";
import { rotaRefusalMessage } from "../../../src/application/rota-format.ts";
import { DIRECTORY_REFUSAL_MESSAGES, RESTORE_WINDOW_TEXTS } from "../../../src/data/copy.ts";
import type { AdminActionState } from "../actions.ts";

export function mapApplicationResult<T>(
  result: ApplicationResult<T>,
  successMessage = "A művelet sikerült.",
): AdminActionState {
  const mapped = mapByState(result, successMessage);
  // The directory commands name their refusals by code (one Hungarian text each, shared with the account page); a
  // refused field carries the words next to it, anything else shows them as the message.
  const words =
    result.state === "success" ||
    !Object.hasOwn(DIRECTORY_REFUSAL_MESSAGES, result.code) ||
    Object.hasOwn(ADMIN_CONFLICT_MESSAGES, result.code)
      ? undefined
      : DIRECTORY_REFUSAL_MESSAGES[result.code];
  if (!words) return mapped;
  return mapped.state === "validation"
    ? { ...mapped, fieldErrors: { ...mapped.fieldErrors, request: words } }
    : { ...mapped, message: words };
}

function mapByState<T>(result: ApplicationResult<T>, successMessage: string): AdminActionState {
  switch (result.state) {
    case "success":
    case "recovery":
      return { state: "success", message: successMessage, code: result.code };
    case "validation":
      // A family that may not hold a duty on that day (BR60.3): one sentence, no field to point at.
      if (result.code === "DUTY_INELIGIBLE") {
        return { state: "validation", message: rotaRefusalMessage(result.code), code: result.code };
      }
      return {
        state: "validation",
        message: "Ellenőrizze a megadott adatokat.",
        code: result.code,
        fieldErrors: translateFieldErrors(result.fieldErrors),
      };
    case "denied":
      return { state: "denied", message: "Nincs jogosultság", code: result.code };
    case "conflict":
      return { state: "conflict", message: conflictMessage(result.code), code: result.code };
    case "invalidated":
      return { state: "invalidated", message: "A művelet már nem érvényes.", code: result.code };
    case "dependency-failure-retryable":
      return {
        state: "retryable",
        message: "Átmeneti hiba történt. Próbálja újra.",
        code: result.code,
        retry: result.retry,
      };
    case "dependency-failure-terminal":
      return {
        state: "terminal",
        message: "Hiba történt. A művelet nem ismételhető meg.",
        code: result.code,
      };
    case "empty":
    case "initial":
    case "loading":
    case "pending":
      return { state: "terminal", message: "A művelet nem fejeződött be.", code: result.code };
  }
}

const VALIDATION_CODE_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  "VAL-REQUIRED": "A mező kitöltése kötelező.",
  "VAL-TOO-LONG": "A megadott érték túl hosszú.",
  "VAL-IDEMPOTENCY-KEY": "Érvénytelen műveleti kulcs.",
  "VAL-EXPECTED-VERSION": "Érvénytelen verzió.",
  "VAL-DATE-RANGE": "Érvénytelen időszak.",
  // The codes the database adapters return for a refused field (src/data/results.ts).
  "VAL-INVALID": "Érvénytelen érték.",
  "VAL-NOT-FOUND": "A hivatkozott elem nem található.",
  "VAL-ARCHIVED": "A hivatkozott elem archivált.",
  "VAL-LOCKED": "Ez az érték már nem módosítható.",
  "VAL-TAKEN": "Ez a név már foglalt.",
});

/** A validation code never reaches the screen as such; readable messages pass through. */
function translateFieldErrors(
  fieldErrors: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> | undefined {
  if (!fieldErrors) return undefined;
  return Object.fromEntries(
    Object.entries(fieldErrors).map(([field, message]) => [
      field,
      VALIDATION_CODE_MESSAGES[message] ?? message,
    ]),
  );
}

/** One Hungarian message for each business conflict an admin screen can meet (BR32.8). */
export const ADMIN_CONFLICT_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  RESTORE_CONFLICT: "Az elem nem állítható vissza, mert ütköző aktív elem létezik.",
  RESTORE_WINDOW_PASSED: RESTORE_WINDOW_TEXTS.refused,
  VERSION_CONFLICT: "Az adatok időközben megváltoztak. Töltse újra az oldalt.",
  ASSIGNMENT_CAPACITY_FULL: "A feladat vagy esemény elérte a kapacitását.",
  DUTY_CLOSED: "A feladat le van zárva, vagy már elkezdődött.",
  DUTY_ALREADY_ASSIGNED: "A család már megkapta ezt a feladatot.",
  DUTY_INELIGIBLE: "A család jelenlegi helyzete miatt nem kaphatja meg ezt a feladatot.",
  DUTY_HAS_SEVERAL_PLACES: "A feladatnak több helye van, ezért itt nem adható át egy családnak.",
  SWAP_NOT_APPLIED: "Ez a csere nincs végrehajtott állapotban, ezért nem vonható vissza.",
  SWAP_CHANGED_SINCE: "A csere óta a feladatok megváltoztak, ezért már nem vonható vissza.",
  REQUEST_CONFLICT: "Az egyik feladathoz időközben másik kérelem érkezett.",
  CANCELLATION_EXPIRED: "A lemondási kérelem lejárt, mert a feladat már elkezdődött.",
  MEMBERSHIP_DUPLICATE: "A család már tagja ennek a csoportnak.",
  ACCOUNT_ALREADY_LINKED: "Ez a fiók már egy másik szülőhöz tartozik.",
  SCHOOL_YEAR_HAS_ACTIVE_GROUPS:
    "A nevelési év nem archiválható, amíg aktív csoportjai vannak. Előbb archiválja a csoportokat.",
});

function conflictMessage(code: string): string {
  return Object.hasOwn(ADMIN_CONFLICT_MESSAGES, code)
    ? ADMIN_CONFLICT_MESSAGES[code]!
    : "A művelet ütközés miatt nem hajtható végre.";
}
