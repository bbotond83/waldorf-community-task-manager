import {
  LIFECYCLE_EXPECTED_OUTCOMES,
  type LifecycleExpectedOutcome,
} from "../application/contracts.ts";
import type {
  AdvancedSettingsModel,
  AdvancedSettingsOutcome,
  DomainOutcome,
  GrantListModel,
  GrantModel,
  GrantOutcome,
  LifecycleListModel,
  LifecycleOutcomeModel,
} from "../application/index.ts";
import {
  blockerSummary,
  GROUP_SCOPE_LABEL,
  ORGANIZATION_SCOPE_LABEL,
  RECIPIENT_OPTIONS,
} from "./copy.ts";
import {
  familyFingerprint,
  type FingerprintKeyResult,
  keyCheckValue,
} from "./family-fingerprint.ts";
import { toErasureTargets } from "./erasures.ts";
import type { DataGateway, Envelope } from "./gateway.ts";
import { payloadFlag, payloadNumber, payloadText, type Payload } from "./payload.ts";
import { toRemovalSteps } from "./removal.ts";
import { toItemsOutcome, toOutcome } from "./results.ts";
import {
  asRow,
  asRows,
  flag,
  integer,
  isUuid,
  oneOf,
  optionalText,
  text,
  type Row,
} from "./values.ts";

/**
 * The admin operations on the reminder setting, the role grants and the family lifecycle (W13 to W16, BR30.10,
 * BR32.10, BR35). Each calls one named function; the functions check the caller's reach themselves.
 */
export type SettingsCall = Readonly<{ payload: Payload; idempotencyKey?: string }>;

const NO_KEY = "";

export async function getSettings(
  gateway: DataGateway,
): Promise<DomainOutcome<AdvancedSettingsModel>> {
  const envelope = await gateway.call("settings_get", {});
  return toOutcome(envelope, (result) => {
    const scope = oneOf(result, "recipient_scope", ["duty", "group"] as const);
    const selected = RECIPIENT_OPTIONS.find((option) => option.scope === scope);
    return Object.freeze({
      recipients: Object.freeze(
        RECIPIENT_OPTIONS.map(({ id, label, summary }) => Object.freeze({ id, label, summary })),
      ),
      selectedRecipientId: selected?.id ?? RECIPIENT_OPTIONS[0].id,
      remindersEnabled: flag(result, "enabled"),
      version: integer(result, "version"),
    });
  });
}

/** settings.save: `recipientId` is one of the two choices the screen offers; anything else is refused by the function. */
export async function saveSettings(
  gateway: DataGateway,
  call: SettingsCall,
): Promise<DomainOutcome<AdvancedSettingsOutcome>> {
  const { payload } = call;
  const key = call.idempotencyKey ?? NO_KEY;
  const recipientId = payloadText(payload, "recipientId") ?? "";
  const option = RECIPIENT_OPTIONS.find((candidate) => candidate.id === recipientId);
  const enabled = payloadFlag(payload, "remindersEnabled") ?? false;
  const envelope = await gateway.call(
    "settings_save",
    {
      p_idempotency_key: key,
      p_expected_version: payloadNumber(payload, "expectedVersion") ?? null,
      p_enabled: enabled,
      // An unknown choice is sent on as it is, so the function answers SETTINGS_RECIPIENT_INVALID.
      p_recipient_scope: option?.scope ?? recipientId,
    },
    key,
  );
  return toOutcome(envelope, (result) =>
    Object.freeze({
      selectedRecipientId: option?.id ?? recipientId,
      remindersEnabled: enabled,
      version:
        typeof result.version === "number"
          ? result.version
          : (payloadNumber(payload, "expectedVersion") ?? 0) + 1,
    }),
  );
}

const GRANT_ROLES = ["parent", "group_admin", "kindergarten_teacher", "super_admin"] as const;

function toGrant(row: Row): GrantModel {
  const scopeLabel =
    row.scope_type === "organization"
      ? ORGANIZATION_SCOPE_LABEL
      : (optionalText(row, "scope_label") ?? GROUP_SCOPE_LABEL);
  return Object.freeze({
    id: text(row, "grant_id"),
    subjectLabel: text(row, "subject_label"),
    role: oneOf(row, "role", GRANT_ROLES),
    scopeLabel,
    version: integer(row, "version"),
    isSelf: flag(row, "is_self"),
  });
}

export async function listGrants(gateway: DataGateway): Promise<DomainOutcome<GrantListModel>> {
  const envelope = await gateway.call("governance_list", {});
  return toItemsOutcome(envelope, (rows) =>
    Object.freeze({ grants: Object.freeze(rows.map(toGrant)) }),
  );
}

/**
 * governance.update revokes a grant (BR32.10): `id` is the grant, `expectedVersion` the account's
 * authorization version shown with it. The account the revoke affects is looked up from the list first so
 * the outcome can name it; the revoke function itself repeats every check.
 */
export async function revokeGrant(
  gateway: DataGateway,
  call: SettingsCall,
): Promise<DomainOutcome<GrantOutcome>> {
  const { payload } = call;
  const id = payloadText(payload, "id") ?? "";
  if (!isUuid(id)) return { state: "denied" };
  const key = call.idempotencyKey ?? NO_KEY;
  const listed = await gateway.call("governance_list", {});
  const subject =
    listed.state === "success"
      ? asRows(listed.items).find((row) => text(row, "grant_id") === id)
      : undefined;
  const envelope = await gateway.call(
    "governance_revoke",
    {
      p_idempotency_key: key,
      p_grant_id: id,
      p_expected_version: payloadNumber(payload, "expectedVersion") ?? null,
    },
    key,
  );
  return toOutcome(envelope, (result) =>
    Object.freeze({
      grantId: id,
      authorizationVersion:
        typeof result.authorization_version === "number"
          ? result.authorization_version
          : (payloadNumber(payload, "expectedVersion") ?? 0) + 1,
      invalidatedSubjectId: subject ? text(subject, "subject_id") : "",
    }),
  );
}

const ELIGIBILITIES = ["eligible-delete", "eligible-anonymize", "blocked"] as const;

function toCandidate(row: Row): LifecycleListModel["candidates"][number] {
  const blockers = Array.isArray(row.blockers)
    ? row.blockers.filter((blocker): blocker is string => typeof blocker === "string")
    : [];
  const summary = blockerSummary(blockers);
  return Object.freeze({
    id: text(row, "family_id"),
    label: text(row, "display_name"),
    eligibility: oneOf(row, "state", ELIGIBILITIES),
    ...(summary !== undefined ? { blockerSummary: summary } : {}),
    version: integer(row, "version"),
  });
}

export async function listLifecycle(
  gateway: DataGateway,
  payload: Payload,
): Promise<DomainOutcome<LifecycleListModel>> {
  const eligibility = payloadText(payload, "eligibility");
  const envelope = await gateway.call("lifecycle_list", {
    p_state: eligibility ? eligibility : null,
  });
  return toItemsOutcome(envelope, (rows) =>
    Object.freeze({ candidates: Object.freeze(rows.map(toCandidate)) }),
  );
}

/**
 * The archived family's current name, as the lifecycle list shows it to this caller, read for this one family without
 * the list's outcome trial (data safety U3, NFR6.2). The fingerprint is made from this server-side value, never from a
 * form field. A caller without reach is denied; a family the list no longer shows has changed since the screen was
 * drawn.
 */
async function candidateName(
  gateway: DataGateway,
  id: string,
): Promise<{ name: string } | DomainOutcome<LifecycleOutcomeModel>> {
  const envelope = await gateway.call("lifecycle_candidate", { p_family_id: id });
  const read = toOutcome(envelope, (current) =>
    current.item === null || current.item === undefined
      ? undefined
      : optionalText(asRow(current.item), "display_name"),
  );
  if (read.state === "denied") return read;
  if (read.state === "success" && read.data !== undefined) return { name: read.data };
  return { state: "invalidated", code: "LIFECYCLE_STALE" };
}

/**
 * The outcome the screen showed, as the database's word (data safety U3, BR5.3). Absent means a caller that does not
 * pin an outcome; a word the database does not know is refused before anything is called.
 */
function expectedOutcomeOf(payload: Payload): LifecycleExpectedOutcome | null | "invalid" {
  const word = payloadText(payload, "expectedOutcome");
  if (word === undefined || word === "") return null;
  return (Object.values(LIFECYCLE_EXPECTED_OUTCOMES) as readonly string[]).includes(word)
    ? (word as LifecycleExpectedOutcome)
    : "invalid";
}

/**
 * lifecycle.run: `id` is the family, `confirmed` is the screen's "yes". Data safety U2 (BR3.1, BR3.2; W5 step 1): the
 * server reads the fingerprint key first; without a usable key nothing is called. It sends the key's check value and the
 * fingerprint of the family's current name, never the key or the name.
 */
export async function runLifecycle(
  gateway: DataGateway,
  call: SettingsCall,
  readKey: () => FingerprintKeyResult,
): Promise<DomainOutcome<LifecycleOutcomeModel>> {
  const { payload } = call;
  const id = payloadText(payload, "id") ?? "";
  if (!isUuid(id)) return { state: "denied" };
  const fingerprintKey = readKey();
  if (!fingerprintKey.ok) return { state: "conflict", code: fingerprintKey.code };
  const expectedOutcome = expectedOutcomeOf(payload);
  if (expectedOutcome === "invalid") {
    return {
      state: "validation",
      fieldErrors: { request: "VAL-INVALID" },
      code: "request_invalid",
    };
  }
  const candidate = await candidateName(gateway, id);
  const key = call.idempotencyKey ?? NO_KEY;
  const runWith = (currentFingerprint: string | null) =>
    gateway.call(
      "lifecycle_run",
      {
        p_idempotency_key: key,
        p_family_id: id,
        p_expected_version: payloadNumber(payload, "expectedVersion") ?? null,
        p_confirmed: payloadFlag(payload, "confirmed") ?? false,
        p_check_value: keyCheckValue(fingerprintKey.key),
        p_current_fingerprint: currentFingerprint,
        p_expected_outcome: expectedOutcome,
      },
      key,
    );
  if (!("name" in candidate)) {
    if (candidate.state === "denied") return candidate;
    return replayedRunOr(candidate, id, await runWith(null));
  }
  const envelope = await runWith(familyFingerprint(fingerprintKey.key, candidate.name));
  return withActualOutcome(toRunOutcome(envelope, id), envelope);
}

/** The run's answer as the screen's model; `replayed` marks a repeat of a run that already happened (QA-36-06). */
function toRunOutcome(envelope: Envelope, familyId: string): DomainOutcome<LifecycleOutcomeModel> {
  return toOutcome(envelope, (result) => {
    const state = result.outcome === "deleted" ? "deleted" : "anonymized";
    // Data safety U2 (BR5.1, BR5.3): the sign-in users of the family's parents, deleted by the server after this answer.
    const erasures = toErasureTargets(result.erasures);
    return Object.freeze({
      familyId,
      state,
      auditEvidenceId: optionalText(result, "audit_event_id") ?? "",
      steps: toRemovalSteps(result.steps),
      ...(erasures.length ? { erasures } : {}),
      ...(result.code === "replayed" ? { replayed: true } : {}),
    });
  });
}

/**
 * The family is no longer on the list (QA-36-06). When this very request already ran, the database answers the repeat
 * with the stored outcome, so the screen can say the run already happened. The call carries no fingerprint of a current
 * name: the database answers a repeat before it reads the fingerprint, and anything that is not a repeat is refused
 * before any write because the fingerprint is missing. Anything but a repeat keeps the stale-list refusal.
 */
function replayedRunOr(
  stale: DomainOutcome<LifecycleOutcomeModel>,
  familyId: string,
  envelope: Envelope,
): DomainOutcome<LifecycleOutcomeModel> {
  if (envelope.state !== "success" || envelope.code !== "replayed") return stale;
  return toRunOutcome(envelope, familyId);
}

/**
 * The refusal for a changed outcome names what the run would have done (data safety U3, BR5.3), so the screen can say
 * it without a second read. Both words are in the database answer; the code carries the actual one.
 */
function withActualOutcome(
  outcome: DomainOutcome<LifecycleOutcomeModel>,
  envelope: Envelope,
): DomainOutcome<LifecycleOutcomeModel> {
  if (outcome.state !== "conflict" || outcome.code !== "LIFECYCLE_OUTCOME_CHANGED") return outcome;
  const actual = envelope.actual_outcome;
  return actual === "deleted" || actual === "anonymized"
    ? { state: "conflict", code: `LIFECYCLE_OUTCOME_CHANGED_${actual.toUpperCase()}` }
    : outcome;
}
