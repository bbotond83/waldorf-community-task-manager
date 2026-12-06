import { beforeEach, expect, it, vi } from "vitest";
import { requestWorld } from "../support/request-world.ts";
const boundary = vi.hoisted(() => ({ revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../../app/_identity/production-request.ts", async () =>
  (await import("../support/request-world.ts")).requestWorldModule(),
);
vi.mock("next/cache", () => ({ revalidatePath: boundary.revalidate }));
beforeEach(() => {
  vi.clearAllMocks();
  requestWorld.reset();
});
function signIn(role: "super_admin" | "group_admin" = "super_admin") {
  requestWorld.signIn(role);
}
/** Makes the data source answer the next admin calls with a named failure or conflict word. */
function force(scenario: string) {
  requestWorld.ports.admin.forcedScenario = scenario;
}
function form(values: Record<string, string> = {}) {
  const result = new FormData();
  for (const [key, value] of Object.entries({
    id: "task-kert",
    expectedVersion: "1",
    idempotencyKey: "coverage:key:0001",
    title: "Invented title",
    ...values,
  }))
    result.set(key, value);
  return result;
}
import { LIFECYCLE_TEXTS } from "../../src/data/copy.ts";
import * as core from "../../app/admin/actions.ts";
import * as advanced from "../../app/admin/advanced-actions.ts";
const initial = { state: "initial" } as const;
const coreCases = [
  ["saveRecordAction", { id: "family-feny" }, "success"],
  ["archiveRecordAction", { id: "family-feny" }, "success"],
  ["restoreRecordAction", { id: "family-napraforgo" }, "success"],
  ["saveTaskAction", { id: "task-kert" }, "success"],
  ["assignTaskAction", { id: "task-kert" }, "success"],
  ["decideApprovalAction", { id: "approval-csere", decision: "approved" }, "success"],
  ["reverseSwapAction", { id: "swap-1" }, "success"],
  ["reassignDutyAction", { id: "task-kert", familyId: "family-feny" }, "success"],
] as const;
for (const [name, values, state] of coreCases) {
  it(name + " authorizes and returns its actual mutation outcome", async () => {
    signIn();
    const result = await core[name](initial, form(values));
    expect(result.state).toBe(state);
    expect(result.code).toBeTruthy();
    expect(boundary.revalidate).toHaveBeenCalled();
  });
  it(name + " rejects malformed metadata and signed-out mutation", async () => {
    expect(
      (
        await core[name](
          initial,
          form({ ...values, id: "!", expectedVersion: "-1", idempotencyKey: "x" }),
        )
      ).state,
    ).toBe("validation");
    expect((await core[name](initial, form(values))).state).toBe("denied");
    expect(boundary.revalidate).not.toHaveBeenCalled();
  });
}
it("normalizes title validation, notes bounds and idempotent repeat", async () => {
  signIn();
  expect((await core.saveRecordAction(initial, form({ title: " " }))).state).toBe("validation");
  expect((await core.saveTaskAction(initial, form({ title: " " }))).state).toBe("validation");
  const input = form({ id: "task-kert" });
  const first = await core.assignTaskAction(initial, input);
  expect(await core.assignTaskAction(initial, input)).toEqual(first);
});
it.each(["saveRecordAction", "saveTaskAction"] as const)(
  "%s names an empty or too long title in Hungarian and creates nothing",
  async (name) => {
    signIn();
    const empty = await core[name](initial, form({ id: "new", title: "   " }));
    expect(empty.state).toBe("validation");
    expect(empty.fieldErrors).toEqual({ title: "A megnevezés megadása kötelező." });
    const long = await core[name](initial, form({ id: "new", title: "x".repeat(121) }));
    expect(long.state).toBe("validation");
    expect(long.fieldErrors).toEqual({
      title: "A megnevezés legfeljebb 120 karakter hosszú lehet.",
    });
    for (const result of [empty, long]) {
      expect(JSON.stringify(result)).not.toMatch(/VAL-/);
    }
    expect(boundary.revalidate).not.toHaveBeenCalled();
    const exact = await core[name](
      initial,
      form({ id: "new", title: "x".repeat(120), idempotencyKey: "coverage:title:max:0001" }),
    );
    expect(exact.state).toBe("success");
  },
);
it.each([
  ["full", "conflict"],
  // A transient source failure is retryable (the old demo classifier mis-labelled it terminal).
  ["retryable", "retryable"],
  ["terminal", "terminal"],
])("maps assignment %s without leaking details", async (scenario, state) => {
  signIn();
  force(scenario);
  const result = await core.assignTaskAction(initial, form());
  expect(result.state).toBe(state);
  expect(result.message).toBeTruthy();
  expect(boundary.revalidate).not.toHaveBeenCalled();
});
it.each([
  ["invalidated", "invalidated"],
  ["denied", "denied"],
  ["retryable", "retryable"],
  ["terminal", "terminal"],
])("maps approval %s to a distinct outcome", async (scenario, state) => {
  signIn();
  force(scenario);
  const result = await core.decideApprovalAction(
    initial,
    form({ id: "approval-csere", decision: "approved" }),
  );
  expect(result.state).toBe(state);
  expect(result.outcome).toBe(state);
});
it("refuses a missing or unknown approval decision before anything is decided (fail closed)", async () => {
  signIn();
  for (const values of [
    { id: "approval-csere" } as Record<string, string>,
    { id: "approval-csere", decision: "" },
    { id: "approval-csere", decision: "approve" },
    { id: "approval-csere", decision: "Rejected" },
  ]) {
    const result = await core.decideApprovalAction(initial, form(values));
    expect(result.state).toBe("validation");
    expect(result.fieldErrors?.decision).toBeTruthy();
  }
  expect(boundary.revalidate).not.toHaveBeenCalled();
  // The request is still open: a valid decision afterwards works.
  expect(
    (await core.decideApprovalAction(initial, form({ id: "approval-csere", decision: "approved" })))
      .state,
  ).toBe("success");
});
it("refuses a duty reassignment without a family and maps the reversal and clash refusals", async () => {
  signIn();
  const none = await core.reassignDutyAction(initial, form({ id: "task-kert" }));
  expect(none.state).toBe("validation");
  expect(none.fieldErrors?.familyId).toBeTruthy();
  force("changed-since");
  const reversal = await core.reverseSwapAction(initial, form({ id: "swap-1" }));
  expect(reversal.state).toBe("conflict");
  expect(reversal.message).toContain("nem vonható vissza");
  force("clash");
  const clash = await core.reassignDutyAction(
    initial,
    form({ id: "task-kert", familyId: "family-feny" }),
  );
  expect(clash.state).toBe("conflict");
});
it("distinguishes rejected and already-decided approvals", async () => {
  signIn();
  expect(
    (await core.decideApprovalAction(initial, form({ id: "approval-csere", decision: "rejected" })))
      .outcome,
  ).toBe("rejected");
  expect(
    (
      await core.decideApprovalAction(
        initial,
        form({
          id: "approval-lezart",
          decision: "approved",
          expectedVersion: "2",
          idempotencyKey: "coverage:closed:0001",
        }),
      )
    ).outcome,
  ).toBe("already-decided");
});
it("rejects unsigned callers at every advanced boundary", async () => {
  for (const action of Object.values(advanced))
    expect(
      (
        await action(
          initial,
          form({
            resolution: "keep-existing",
            recipientId: "allowed",
          }),
        )
      ).state,
    ).toBe("denied");
});
it("returns field-specific advanced validation", async () => {
  signIn();
  expect((await advanced.saveAdvancedSettingsAction(initial, form())).fieldErrors).toHaveProperty(
    "recipientId",
  );
});
it("sends no scenario value in any admin payload, whatever the form carries", async () => {
  signIn();
  const seen: unknown[] = [];
  const port = requestWorld.ports.admin;
  const original = port.execute.bind(port);
  port.execute = (async (input: { payload: Record<string, unknown> }) => {
    seen.push(input.payload);
    return original(input as never);
  }) as typeof port.execute;
  await core.assignTaskAction(initial, form({ scenario: "full" }));
  await core.decideApprovalAction(
    initial,
    form({ id: "approval-csere", decision: "approved", scenario: "denied" }),
  );
  await core.archiveRecordAction(initial, form({ id: "family-feny", scenario: "terminal" }));
  await advanced.retryReminderAction(
    initial,
    form({
      targetId: "11111111-0000-4000-8000-0000000000a1",
      kind: "reminder_24h",
      targetType: "task",
      expected: JSON.stringify([{ id: "22222222-0000-4000-8000-0000000000b1", tryCount: 3 }]),
      expectedVersion: "1",
      idempotencyKey: "coverage:retry:0001",
      scenario: "terminal",
    }),
  );
  expect(seen.length).toBeGreaterThanOrEqual(4);
  for (const payload of seen) expect(payload).not.toHaveProperty("scenario");
});
it.each(["FINGERPRINT_KEY_MISSING", "FINGERPRINT_KEY_MISMATCH"])(
  "the lifecycle run without a usable fingerprint key (%s) says in Hungarian that nothing happened (data safety U2, BR3.2)",
  async (scenario) => {
    signIn();
    force(scenario);
    const result = await advanced.runLifecycleAction(initial, form({ familyId: "family-feny" }));
    expect(result.state).toBe("conflict");
    expect(result.message).toBe(
      "A titkos kulcs hiányzik, vagy nem egyezik a korábban rögzítettel, ezért nem történt semmi.",
    );
    expect(result.message).not.toMatch(/[0-9a-f]{64}/);
  },
);
const lifecycleForm = (values: Record<string, string> = {}) =>
  form({
    familyId: "family-departed",
    expectedVersion: "1",
    confirmed: "yes",
    idempotencyKey: "coverage:lifecycle:0001",
    ...values,
  });
it("the lifecycle run says what it did in the words of its outcome (data safety U3, FR7)", async () => {
  signIn();
  const result = await advanced.runLifecycleAction(
    initial,
    lifecycleForm({ expectedOutcome: "anonymized" }),
  );
  expect(result).toMatchObject({ state: "success", message: LIFECYCLE_TEXTS.success.anonymized });
});
it("the lifecycle run refuses an outcome that differs from the screen's and says what it would have been (BR5.3)", async () => {
  signIn();
  const result = await advanced.runLifecycleAction(
    initial,
    lifecycleForm({ expectedOutcome: "deleted" }),
  );
  expect(result).toMatchObject({
    state: "conflict",
    code: "LIFECYCLE_OUTCOME_CHANGED_ANONYMIZED",
    message: LIFECYCLE_TEXTS.outcomeChangedTo.anonymized,
  });
  expect(result.message).toMatch(/Semmi sem történt/);
  // Nothing ran, so the same family is still there: the right outcome now works.
  // The reloaded screen carries the real outcome, and its request key names it, so it is a new request.
  const again = await advanced.runLifecycleAction(
    initial,
    lifecycleForm({
      expectedOutcome: "anonymized",
      idempotencyKey: "coverage:lifecycle:0002",
    }),
  );
  expect(again.state).toBe("success");
});
it.each(["retryable", "terminal"])(
  "an unexpected failure (%s) of the lifecycle run says the outcome is unknown and logs the operation, the code and the key only (BR8.1)",
  async (scenario) => {
    signIn();
    force(scenario);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await advanced.runLifecycleAction(
      initial,
      lifecycleForm({ expectedOutcome: "anonymized" }),
    );
    expect(result.message).toBe(LIFECYCLE_TEXTS.unknown);
    expect(result.message).not.toMatch(/semmi sem változott/i);
    expect(logged).toHaveBeenCalledTimes(1);
    const [label, fields] = logged.mock.calls[0]!;
    expect(label).toBe("lifecycle run failed");
    expect(Object.keys(fields as object).sort()).toEqual(["code", "operation", "requestId"]);
    expect((fields as { requestId: string }).requestId).toBe("coverage:lifecycle:0001");
    logged.mockRestore();
  },
);
it("runs advanced mutation outcomes with real invalid identities", async () => {
  signIn();
  const actions = [
    advanced.retryReminderAction,
    advanced.updateGrantAction,
    advanced.runLifecycleAction,
    advanced.saveAdvancedSettingsAction,
  ];
  for (let index = 0; index < actions.length; index++) {
    const result = await actions[index]!(
      initial,
      form({
        previewId: "unknown",
        runId: "unknown",
        jobId: "unknown",
        grantId: "unknown",
        familyId: "unknown",
        recipientId: "unknown",
        resolution: "keep-existing",
        idempotencyKey: "coverage:advanced:" + index,
        correlationId: "coverage:correlation:" + index,
      }),
    );
    expect(["denied", "conflict", "validation", "invalidated"]).toContain(result.state);
    expect(result.message).toBeTruthy();
  }
});
