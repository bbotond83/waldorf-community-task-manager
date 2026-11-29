import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { foundParent, loadOutcome } from "./answers.ts";
import { type Answer, LoaderFailure } from "./loader.ts";

const answer = (state: string, change: Partial<Answer> = {}): Answer => ({
  state,
  reference: null,
  code: null,
  ...change,
});

const databaseFailed = (error: unknown) =>
  error instanceof LoaderFailure && error.code === "database_failed";

describe("what a load's answer means", () => {
  it("tells loaded, already loaded and changed apart, each with its record", () => {
    assert.deepEqual(loadOutcome(answer("success", { reference: "a" })), {
      kind: "loaded",
      reference: "a",
    });
    assert.deepEqual(loadOutcome(answer("success", { reference: "b", code: "replayed" })), {
      kind: "already",
      reference: "b",
    });
    assert.deepEqual(
      loadOutcome(answer("conflict", { reference: "c", code: "idempotency_key_reused" })),
      { kind: "changed", reference: "c" },
    );
  });

  it("refuses a key another community holds, and any other conflict", () => {
    for (const code of ["idempotency_key_reused", "version_conflict", null]) {
      assert.deepEqual(loadOutcome(answer("conflict", { code })), {
        kind: "refused",
        reason: "refused",
      });
    }
  });

  it("names a refusal only in the report's own words", () => {
    const refused = (change: Partial<Answer>) => loadOutcome(answer("validation", change));
    assert.deepEqual(refused({ code: "field_invalid", field: "note", reason: "required" }), {
      kind: "refused",
      field: "note",
      reason: "required",
    });
    assert.deepEqual(refused({ code: "field_invalid", field: "note", reason: "Titok" }), {
      kind: "refused",
      field: "note",
      reason: "invalid",
    });
    assert.deepEqual(refused({ code: "toString" }), { kind: "refused", reason: "refused" });
  });

  it("stops the run on a state a load never answers", () => {
    for (const state of ["denied", "not_found", "success"]) {
      assert.throws(() => loadOutcome(answer(state)), databaseFailed, state);
    }
  });

  it("takes one parent from a lookup, or none", () => {
    assert.equal(foundParent(answer("success", { reference: "p" })), "p");
    assert.equal(foundParent(answer("success", { code: "parent_not_single" })), null);
    assert.equal(foundParent(answer("validation", { code: "request_invalid" })), null);
    assert.throws(() => foundParent(answer("denied")), databaseFailed);
  });
});
