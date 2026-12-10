import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  ACCOUNT_ID,
  ATTEMPT_ID,
  envelope,
  fakeAdmin,
  fakeDatabase,
  fakeService,
  fakeSession,
  ok,
  recordingEvents,
  rateLimited,
  rejected,
  unavailable,
} from "../../tests/support/identity-fakes.ts";
import { keyedHash } from "./crypto.ts";
import { createEventEmitter } from "./events.ts";
import {
  resetHousekeepingClockForTests,
  SIGN_IN_INVALID,
  SIGN_IN_LOCKED,
  SIGN_IN_RATE_LIMITED,
  signIn,
  validateSignInForm,
} from "./sign-in.ts";

const SECRET = "k".repeat(40);
const EMAIL = "person@example.test";
const HASH = keyedHash(EMAIL, SECRET, "email");

function setup(
  options: {
    service?: Parameters<typeof fakeService>[0];
    lockout?: ReturnType<typeof envelope>;
    active?: boolean | "unavailable";
    now?: () => number;
    housekeeping?: () => Promise<void>;
  } = {},
) {
  const service = fakeService(options.service);
  const admin = fakeAdmin(
    options.lockout ? { sign_in_attempt_reserve: () => options.lockout! } : {},
  );
  const database = fakeDatabase({ active: options.active ?? true });
  const events = recordingEvents();
  const deps = {
    service,
    admin,
    database,
    events,
    emailKeySecret: SECRET,
    now: options.now ?? (() => Date.now()),
    housekeeping: options.housekeeping,
  };
  return { deps, service, admin, events };
}

const names = (calls: { name: string }[]) => calls.map((call) => call.name);

describe("sign-in (W1; BR2.1 to BR2.3)", () => {
  beforeEach(() => resetHousekeepingClockForTests());

  it("reserves the attempt first, then checks the credentials, and on success clears the attempts and returns the tokens", async () => {
    const { deps, service, admin, events } = setup();
    const result = await signIn({ email: "  Person@Example.test ", password: "password-1x" }, deps);
    assert.equal(result.state, "success");
    if (result.state === "success") {
      assert.equal(result.data.accountId, ACCOUNT_ID);
      assert.ok(result.data.accessToken && result.data.refreshToken);
    }
    assert.deepEqual(names(admin.calls), ["sign_in_attempt_reserve", "sign_in_attempt_clear"]);
    assert.deepEqual(admin.calls[0]!.args, [{ p_email_hash: HASH }]);
    assert.deepEqual(admin.calls[1]!.args, [{ p_email_hash: HASH }]);
    assert.deepEqual(service.calls[0]!.args, [EMAIL, "password-1x"]);
    assert.deepEqual(
      events.events.map((entry) => entry.event),
      ["sign_in_success"],
    );
  });

  it("answers a locked address with the try-again-later result and never checks the password", async () => {
    const { deps, service, admin, events } = setup({ lockout: envelope("success", "locked") });
    const result = await signIn({ email: EMAIL, password: "password-1x" }, deps);
    assert.equal(result.state, "denied");
    assert.equal(result.code, SIGN_IN_LOCKED);
    assert.equal(service.calls.length, 0);
    assert.deepEqual(names(admin.calls), ["sign_in_attempt_reserve"]);
    assert.deepEqual(
      events.events.map((entry) => entry.event),
      ["lockout"],
    );
  });

  it("answers a wrong password, an unknown address and a banned account with the same generic result; the reservation is the one record, so one database call", async () => {
    for (const code of ["invalid_credentials", "user_not_found", "user_banned"]) {
      const { deps, admin } = setup({ service: { passwordSignIn: async () => rejected(code) } });
      const result = await signIn({ email: EMAIL, password: "password-1x" }, deps);
      assert.equal(result.state, "denied", code);
      assert.equal(result.code, SIGN_IN_INVALID, code);
      assert.deepEqual(names(admin.calls), ["sign_in_attempt_reserve"], code);
    }
  });

  it("answers a rate-limited service with its own retryable code and gives the attempt back, so a burst never counts toward a lock", async () => {
    const { deps, admin, events } = setup({ service: { passwordSignIn: async () => rateLimited } });
    const result = await signIn({ email: EMAIL, password: "password-1x" }, deps);
    assert.equal(result.state, "dependency-failure-retryable");
    assert.equal(result.code, SIGN_IN_RATE_LIMITED);
    assert.deepEqual(names(admin.calls), ["sign_in_attempt_reserve", "sign_in_attempt_release"]);
    assert.deepEqual(admin.calls[1]!.args, [{ p_email_hash: HASH, p_attempt_id: ATTEMPT_ID }]);
    assert.deepEqual(
      events.events.map((entry) => entry.event),
      ["sign_in_failure"],
    );
  });

  it("refuses a session of a deactivated account that the service still issued, ends it, and answers generically", async () => {
    const { deps, service, admin } = setup({ active: false });
    const result = await signIn({ email: EMAIL, password: "password-1x" }, deps);
    assert.equal(result.code, SIGN_IN_INVALID);
    assert.deepEqual(names(service.calls), ["passwordSignIn", "signOut"]);
    assert.deepEqual(names(admin.calls), ["sign_in_attempt_reserve"]);
  });

  it("answers malformed input like a wrong password without any call", async () => {
    for (const input of [
      { email: "", password: "x" },
      { email: "not-an-address", password: "x" },
      { email: EMAIL, password: "" },
    ]) {
      const { deps, service, admin } = setup();
      const result = await signIn(input, deps);
      assert.equal(result.code, SIGN_IN_INVALID);
      assert.equal(service.calls.length + admin.calls.length, 0);
    }
  });

  it("returns a retryable result, creating no session and keeping no attempt, when a dependency is down", async () => {
    const down = setup({ service: { passwordSignIn: async () => unavailable } });
    assert.equal(
      (await signIn({ email: EMAIL, password: "password-1x" }, down.deps)).state,
      "dependency-failure-retryable",
    );
    assert.deepEqual(names(down.admin.calls), [
      "sign_in_attempt_reserve",
      "sign_in_attempt_release",
    ]);

    const dbDown = setup({ active: "unavailable" });
    assert.equal(
      (await signIn({ email: EMAIL, password: "password-1x" }, dbDown.deps)).state,
      "dependency-failure-retryable",
    );
    assert.deepEqual(
      names(dbDown.service.calls),
      ["passwordSignIn", "signOut"],
      "the session that was just issued is ended",
    );
    assert.deepEqual(
      names(dbDown.admin.calls),
      ["sign_in_attempt_reserve", "sign_in_attempt_release"],
      "a failed session-active check is no fault of the person",
    );
  });

  it("refuses the sign-in when the reserve step cannot be reached or answers something unexpected, and never calls the sign-in service (fail closed)", async () => {
    const unreachable = setup();
    unreachable.deps.admin.callFunction = async () => ({ ok: false, kind: "unavailable" });
    const first = await signIn({ email: EMAIL, password: "password-1x" }, unreachable.deps);
    assert.equal(first.state, "dependency-failure-retryable");
    assert.equal(
      unreachable.service.calls.length,
      0,
      "nothing is checked when the lockout cannot be",
    );
    assert.deepEqual(
      unreachable.events.events.map((entry) => [entry.event, entry.code]),
      [["lockout_step_failed", "reserve"]],
    );

    for (const answer of [
      envelope("denied", "admin_access_required"),
      envelope("success", "odd"),
    ]) {
      const odd = setup({ lockout: answer });
      const result = await signIn({ email: EMAIL, password: "password-1x" }, odd.deps);
      assert.equal(result.state, "dependency-failure-retryable");
      assert.equal(odd.service.calls.length, 0);
    }
  });

  it("keeps the sign-in when the clear fails after a correct password, and says so in one event line", async () => {
    const { deps, events } = setup();
    deps.admin.callFunction = async (name) =>
      name === "sign_in_attempt_clear"
        ? { ok: false, kind: "unavailable" }
        : envelope("success", "reserved", null, { attempt_id: ATTEMPT_ID });
    const result = await signIn({ email: EMAIL, password: "password-1x" }, deps);
    assert.equal(result.state, "success");
    assert.deepEqual(
      events.events.map((entry) => [entry.event, entry.code]),
      [
        ["lockout_step_failed", "clear"],
        ["sign_in_success", undefined],
      ],
    );
  });

  it("answers as before when the release fails after a service outage, and says so in one event line", async () => {
    const { deps, events } = setup({ service: { passwordSignIn: async () => unavailable } });
    deps.admin.callFunction = async (name) =>
      name === "sign_in_attempt_release"
        ? { ok: false, kind: "unavailable" }
        : envelope("success", "reserved", null, { attempt_id: ATTEMPT_ID });
    const result = await signIn({ email: EMAIL, password: "password-1x" }, deps);
    assert.equal(result.state, "dependency-failure-retryable");
    assert.deepEqual(
      events.events.map((entry) => [entry.event, entry.code]),
      [["lockout_step_failed", "release"]],
    );
  });

  it("lets only as many simultaneous wrong guesses reach the sign-in service as the lock allows (NFR1.1)", async () => {
    // A reserve step that behaves like the database one: serialised, five attempts then locked. Four are already counted.
    let counted = 4;
    const { deps, service } = setup({
      service: { passwordSignIn: async () => rejected("invalid_credentials") },
    });
    deps.admin.callFunction = async (name) => {
      if (name !== "sign_in_attempt_reserve") return envelope("success", "ok");
      await Promise.resolve();
      if (counted >= 5) return envelope("success", "locked");
      counted += 1;
      return envelope("success", "reserved", null, { attempt_id: ATTEMPT_ID });
    };
    const results = await Promise.all(
      Array.from({ length: 10 }, () => signIn({ email: EMAIL, password: "wrong-guess-1" }, deps)),
    );
    assert.equal(service.calls.length, 1, "exactly one guess is checked");
    assert.equal(results.filter((result) => result.code === SIGN_IN_LOCKED).length, 9);
    assert.equal(results.filter((result) => result.code === SIGN_IN_INVALID).length, 1);
  });

  it("never writes the address into the lockout_step_failed line", async () => {
    const lines: string[] = [];
    const { deps } = setup();
    deps.admin.callFunction = async () => ({ ok: false, kind: "unavailable" });
    await signIn(
      { email: EMAIL, password: "password-1x" },
      { ...deps, events: createEventEmitter({ secret: SECRET, sink: (line) => lines.push(line) }) },
    );
    assert.equal(lines.length, 1);
    assert.equal(JSON.parse(lines[0]!).event, "lockout_step_failed");
    assert.equal(JSON.parse(lines[0]!).code, "reserve");
    assert.equal(lines[0]!.includes(EMAIL) || lines[0]!.includes("example.test"), false);
  });

  it("never writes the address, the password or a token into an event line", async () => {
    const lines: string[] = [];
    const { deps } = setup({ service: { passwordSignIn: async () => rejected() } });
    const real = {
      ...deps,
      events: createEventEmitter({ secret: SECRET, sink: (line) => lines.push(line) }),
    };
    await signIn({ email: EMAIL, password: "password-1x" }, real);
    assert.equal(lines.length, 1);
    const text = lines.join("\n");
    assert.equal(
      text.includes(EMAIL) || text.includes("password-1x") || text.includes("example.test"),
      false,
    );
    assert.equal(JSON.parse(lines[0]!).event, "sign_in_failure");
  });

  it("runs the housekeeping at most once an hour, and a failing housekeeping never blocks the person", async () => {
    let clock = 10 * 60 * 60 * 1000;
    let runs = 0;
    const { deps } = setup({
      now: () => clock,
      housekeeping: async () => {
        runs += 1;
        throw new Error("housekeeping failed");
      },
    });
    assert.equal((await signIn({ email: EMAIL, password: "password-1x" }, deps)).state, "success");
    assert.equal((await signIn({ email: EMAIL, password: "password-1x" }, deps)).state, "success");
    assert.equal(runs, 1);
    clock += 61 * 60 * 1000;
    await signIn({ email: EMAIL, password: "password-1x" }, deps);
    assert.equal(runs, 2);
    const without = setup();
    assert.equal(
      (await signIn({ email: EMAIL, password: "password-1x" }, without.deps)).state,
      "success",
    );
  });

  it("validates the form fields before submit", () => {
    assert.equal(validateSignInForm({ email: EMAIL, password: "x" }), undefined);
    const empty = validateSignInForm({ email: " ", password: "" });
    assert.equal(empty?.state, "validation");
    if (empty?.state === "validation")
      assert.deepEqual(empty.fieldErrors, { email: "required", password: "required" });
  });

  it("uses the session that the service returned, not a new one", async () => {
    const issued = fakeSession({ refreshToken: "refresh-of-this-session" });
    const { deps } = setup({ service: { passwordSignIn: async () => ok(issued) } });
    const result = await signIn({ email: EMAIL, password: "password-1x" }, deps);
    assert.equal(result.state === "success" && result.data.refreshToken, "refresh-of-this-session");
  });
});
