import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ATTEMPT_ID,
  envelope,
  fakeAdmin,
  recordingEvents,
  unavailable,
} from "../../tests/support/identity-fakes.ts";
import { clearAttempts, releaseAttempt, reserveAttempt } from "./lockout.ts";

const EMAIL = "person@example.test";
const HASH = "a".repeat(64);

function setup(handlers: Parameters<typeof fakeAdmin>[0] = {}) {
  const admin = fakeAdmin(handlers);
  const events = recordingEvents();
  return { deps: { admin, events }, admin, events };
}
const reasons = (events: ReturnType<typeof recordingEvents>) =>
  events.events.map((entry) => [entry.event, entry.code]);

describe("the app-side lockout steps", () => {
  it("reserve answers reserved with the attempt id, or locked", async () => {
    const { deps, admin } = setup();
    assert.deepEqual(await reserveAttempt(deps, EMAIL, HASH), {
      kind: "reserved",
      attemptId: ATTEMPT_ID,
    });
    assert.deepEqual(admin.calls[0]!.args, [{ p_email_hash: HASH }]);
    const locked = setup({ sign_in_attempt_reserve: () => envelope("success", "locked") });
    assert.deepEqual(await reserveAttempt(locked.deps, EMAIL, HASH), { kind: "locked" });
    assert.deepEqual(reasons(locked.events), []);
  });

  it("reserve fails closed, with one event line, on an outage, a refusal, an odd code or a missing id", async () => {
    for (const answer of [
      unavailable,
      envelope("denied", "admin_access_required"),
      envelope("success", "odd"),
      envelope("success", "reserved"),
    ]) {
      const { deps, events } = setup({ sign_in_attempt_reserve: () => answer });
      assert.deepEqual(await reserveAttempt(deps, EMAIL, HASH), { kind: "failed" });
      assert.deepEqual(reasons(events), [["lockout_step_failed", "reserve"]]);
    }
  });

  it("release sends the attempt id, and a failure only writes an event line", async () => {
    const good = setup();
    await releaseAttempt(good.deps, EMAIL, HASH, ATTEMPT_ID);
    assert.deepEqual(good.admin.calls[0]!.args, [{ p_email_hash: HASH, p_attempt_id: ATTEMPT_ID }]);
    assert.deepEqual(reasons(good.events), []);
    const bad = setup({ sign_in_attempt_release: () => envelope("validation", "attempt_missing") });
    await releaseAttempt(bad.deps, EMAIL, HASH, ATTEMPT_ID);
    assert.deepEqual(reasons(bad.events), [["lockout_step_failed", "release"]]);
  });

  it("clear sends only the hash, and a failure only writes an event line", async () => {
    const good = setup();
    await clearAttempts(good.deps, EMAIL, HASH);
    assert.deepEqual(good.admin.calls[0]!.args, [{ p_email_hash: HASH }]);
    assert.deepEqual(reasons(good.events), []);
    const bad = setup({ sign_in_attempt_clear: () => unavailable });
    await clearAttempts(bad.deps, EMAIL, HASH);
    assert.deepEqual(reasons(bad.events), [["lockout_step_failed", "clear"]]);
  });
});
