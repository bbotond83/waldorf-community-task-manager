import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  familyRemovalState,
  lifecycleRequestKey,
  parentRemovalState,
  removalRequestKey,
} from "../../app/admin/_lib/removal-state.ts";
import { LIFECYCLE_EXPECTED_OUTCOMES } from "../../src/application/contracts.ts";
import type { AdminItemModel, ApplicationResult } from "../../src/application/index.ts";
import { LIFECYCLE_TEXTS, REMOVAL_TEXTS } from "../../src/data/copy.ts";

/** Data safety U3 (FR6, FR7, BR5.3, BR8.1, BR8.2, NFR6.11): the pieces of the removal results that need no database. */

const FAMILY = "aaaaaaaa-0000-4000-8000-0000000000f1";
const PARENT = "aaaaaaaa-0000-4000-8000-000000000001";

const found = (extra: Partial<AdminItemModel>): ApplicationResult<AdminItemModel> =>
  ({
    state: "success",
    code: "SUCCESS",
    data: { id: FAMILY, title: "Minta család", state: "active", kind: "family", ...extra },
  }) as ApplicationResult<AdminItemModel>;
const failed = (state: string) =>
  ({ state, code: "X" }) as unknown as ApplicationResult<AdminItemModel>;

describe("the three-way removal read", () => {
  it("reads a family as removed, not removed, or unknown", () => {
    expect(familyRemovalState(found({ state: "archived" }))).toBe("removed");
    expect(familyRemovalState(found({ state: "active" }))).toBe("not-removed");
    for (const state of ["denied", "empty", "retryable", "terminal", "invalidated"]) {
      expect(familyRemovalState(failed(state))).toBe("unknown");
    }
    expect(familyRemovalState(undefined)).toBe("unknown");
    expect(familyRemovalState(found({ kind: "group" }))).toBe("unknown");
  });

  it("reads a parent as removed once the family no longer lists them, and as unknown when the list is missing", () => {
    const parents = (ids: string[]) =>
      found({ details: { parents: ids.map((id) => ({ id })), children: [], groups: [] } } as never);
    expect(parentRemovalState(parents(["other"]), PARENT)).toBe("removed");
    expect(parentRemovalState(parents([PARENT, "other"]), PARENT)).toBe("not-removed");
    expect(parentRemovalState(found({}), PARENT)).toBe("unknown");
    expect(parentRemovalState(failed("terminal"), PARENT)).toBe("unknown");
    expect(parentRemovalState(undefined, PARENT)).toBe("unknown");
  });
});

describe("the request keys", () => {
  it("are built from the record, its version and (for a run) the outcome, with nothing random", () => {
    expect(removalRequestKey("family", FAMILY, 4)).toBe(`remove:family:${FAMILY}:v4`);
    expect(removalRequestKey("family", FAMILY, 4)).toBe(removalRequestKey("family", FAMILY, 4));
    expect(removalRequestKey("family", FAMILY, 5)).not.toBe(removalRequestKey("family", FAMILY, 4));
    expect(removalRequestKey("parent", PARENT, 4)).not.toBe(removalRequestKey("family", PARENT, 4));
    expect(lifecycleRequestKey(FAMILY, 2, "deleted")).not.toBe(
      lifecycleRequestKey(FAMILY, 2, "anonymized"),
    );
  });

  it("fit the 8 to 128 character shape every request key must have", () => {
    const shape = /^[A-Za-z0-9][A-Za-z0-9:_-]{7,127}$/;
    expect(removalRequestKey("parent", FAMILY, 123456)).toMatch(shape);
    expect(lifecycleRequestKey(FAMILY, 123456, "anonymized")).toMatch(shape);
  });
});

describe("the removal and lifecycle texts", () => {
  const all = [
    REMOVAL_TEXTS.failed,
    REMOVAL_TEXTS.recordUnknown,
    ...Object.values(LIFECYCLE_TEXTS.button),
    ...Object.values(LIFECYCLE_TEXTS.confirmation),
    ...Object.values(LIFECYCLE_TEXTS.success),
    LIFECYCLE_TEXTS.outcomeChanged,
    ...Object.values(LIFECYCLE_TEXTS.outcomeChangedTo),
    LIFECYCLE_TEXTS.unknown,
  ];

  it("an unknown outcome never says nothing changed, and says trying again is safe", () => {
    for (const message of [REMOVAL_TEXTS.failed, LIFECYCLE_TEXTS.unknown]) {
      expect(message).toMatch(/^Nem tudjuk/);
      expect(message).toMatch(/biztonságos/);
      expect(message).not.toMatch(/semmi sem változott/);
    }
  });

  it("a changed outcome says that nothing happened and what to do", () => {
    for (const message of [
      LIFECYCLE_TEXTS.outcomeChanged,
      ...Object.values(LIFECYCLE_TEXTS.outcomeChangedTo),
    ]) {
      expect(message).toMatch(/semmi sem történt/i);
      expect(message).toMatch(/[Tt]öltse be újra/);
    }
  });

  it("the buttons and confirmations name the outcome, and no text carries a name, address or number", () => {
    expect(LIFECYCLE_TEXTS.button.deleted).toMatch(/Törlés/);
    expect(LIFECYCLE_TEXTS.button.anonymized).toMatch(/Anonimizálás/);
    expect(LIFECYCLE_TEXTS.confirmation.deleted).toMatch(/törlőd/);
    expect(LIFECYCLE_TEXTS.confirmation.anonymized).toMatch(/anonimizálód/);
    for (const message of all) {
      expect(message).not.toMatch(/@|\d/);
    }
  });
});

describe("the outcome words (NFR6.11)", () => {
  const migration = readFileSync(
    "supabase/migrations/20261084_removal_outcome_and_leaks.sql",
    "utf8",
  );

  it("are the two words the migration decides and compares", () => {
    const words = Object.values(LIFECYCLE_EXPECTED_OUTCOMES).sort();
    expect(words).toEqual(["anonymized", "deleted"]);
    for (const word of words) {
      expect(migration).toContain(`'${word}'`);
    }
    expect(migration).toContain("then 'anonymized' else 'deleted'");
  });

  it("map the list's two eligible states and nothing else", () => {
    expect(Object.keys(LIFECYCLE_EXPECTED_OUTCOMES).sort()).toEqual([
      "eligible-anonymize",
      "eligible-delete",
    ]);
  });
});
