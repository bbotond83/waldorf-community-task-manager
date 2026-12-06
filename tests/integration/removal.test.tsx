/**
 * The server actions behind the two removals (U14): the parent's removal and the archiving of a family. What the
 * database does is covered by tests/database/removal-*.test.ts; here only what happens around its answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { RemovalReportModel } from "../../src/application/index.ts";
import { LIFECYCLE_TEXTS, REMOVAL_TEXTS } from "../../src/data/copy.ts";
import { requestWorld } from "../support/request-world.ts";
import { removedParent, RetryableDoubleFailure } from "../support/port-doubles.ts";
import {
  envelope,
  fakeAdmin,
  ok,
  recordingEvents,
  unavailable,
  type FakeAdmin,
} from "../support/identity-fakes.ts";

const identity = vi.hoisted(() => ({ runtime: undefined as unknown, throwRuntime: false }));

vi.mock("server-only", () => ({}));
vi.mock("../../app/_identity/production-request.ts", async () =>
  (await import("../support/request-world.ts")).requestWorldModule(),
);
vi.mock("../../src/identity/runtime.ts", async (original) => ({
  ...(await original<typeof import("../../src/identity/runtime.ts")>()),
  getIdentityRuntime: () => {
    if (identity.throwRuntime) throw new Error("CONFIG_INVALID");
    return identity.runtime;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const PARENT = "aaaaaaaa-0000-4000-8000-000000000001";
const FAMILY = "aaaaaaaa-0000-4000-8000-0000000000f1";
const ACCOUNT_A = "bbbbbbbb-0000-4000-8000-00000000000a";
const ACCOUNT_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const KEY = "attempt:0123456789abcdef";
const GROUP = "cccccccc-0000-4000-8000-000000000001";
const WARNING =
  "Egy kijelentkeztetés nem sikerült; a fiók a következő kérésnél úgyis le lesz tiltva.";
const UNKNOWN_OUTCOME = REMOVAL_TEXTS.failed;

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
const parentForm = () =>
  form({ parentId: PARENT, familyId: FAMILY, expectedVersion: "3", idempotencyKey: KEY });
const familyForm = (kind = "family") =>
  form({ id: FAMILY, kind, expectedVersion: "3", idempotencyKey: KEY });

const familyReport = (endedAccountIds: readonly string[]): RemovalReportModel => ({
  subject: { kind: "family", id: FAMILY },
  steps: [],
  endedAccountIds,
  groupsLeftWithoutCoordinator: [],
  auditEvidenceId: "audit-removal",
});

/** Accounts whose ban fails every time; every other call succeeds. */
function installIdentity(failing: readonly string[] = []) {
  const admin: FakeAdmin = fakeAdmin(
    { sessions_remove: () => envelope("success", "ok") },
    { setBan: async (id) => (failing.includes(id) ? unavailable : ok(null)) },
  );
  const events = recordingEvents();
  identity.runtime = { admin, events };
  return { admin, events };
}

const bannedIds = (admin: FakeAdmin) =>
  admin.calls.filter((call) => call.name === "setBan").map((call) => call.args[0]);
const endedSessionCalls = (admin: FakeAdmin) =>
  admin.calls.filter((call) => call.name === "sessions_remove").length;

/** The database's answer to the family archive. */
function familyAnswer(outcome: unknown) {
  return vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue(outcome as never);
}
const removedFamily = (endedAccountIds: readonly string[]) => ({
  state: "success",
  data: { completed: true, removal: familyReport(endedAccountIds) },
});

const removeParent = async (data = parentForm()) =>
  (await import("../../app/admin/parent-actions.ts")).removeParentAction(
    { state: "initial" },
    data,
  );
const archive = async (data = familyForm()) =>
  (await import("../../app/admin/actions.ts")).archiveRecordAction({ state: "initial" }, data);

let logged: MockInstance;

beforeEach(() => {
  requestWorld.reset();
  requestWorld.signIn("super_admin");
  identity.throwRuntime = false;
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("ending the sign-ins after a removal (NFR3.2)", () => {
  it("ends every account of a removed family and leads to the result page", async () => {
    const harness = installIdentity();
    familyAnswer(removedFamily([ACCOUNT_A, ACCOUNT_B]));
    const result = await archive();
    expect(result).toEqual({
      state: "success",
      message: "A család eltávolítva.",
      code: expect.any(String),
      resultPath: `/admin/nyilvantartasok/${FAMILY}/eltavolitas/eredmeny?allapot=eltavolitva`,
    });
    expect(bannedIds(harness.admin)).toEqual([ACCOUNT_A, ACCOUNT_B]);
    expect(endedSessionCalls(harness.admin)).toBe(2);
    expect(logged).not.toHaveBeenCalled();
  });

  it("ends every account a parent removal returned and leads to the result page", async () => {
    const harness = installIdentity();
    requestWorld.ports.directory.removeAnswer = {
      state: "success",
      data: removedParent(PARENT, [ACCOUNT_A, ACCOUNT_B]),
    };
    const result = await removeParent();
    expect(result.message).toBe("A szülő eltávolítva.");
    expect(result.resultPath).toBe(
      `/admin/nyilvantartasok/${FAMILY}/szulo/${PARENT}/eltavolitas/eredmeny?allapot=eltavolitva`,
    );
    expect(bannedIds(harness.admin)).toEqual([ACCOUNT_A, ACCOUNT_B]);
  });

  it("retries a failed session end, goes on to the next account, warns, and logs code and id only", async () => {
    const harness = installIdentity([ACCOUNT_A]);
    familyAnswer(removedFamily([ACCOUNT_A, ACCOUNT_B]));
    const result = await archive();
    expect(result).toMatchObject({
      state: "success",
      code: "SIGN_IN_FOLLOW_UP_PENDING",
      message: `A család eltávolítva. ${WARNING}`,
    });
    expect(result.resultPath).toContain("&kijelentkezes=sikertelen");
    expect(bannedIds(harness.admin)).toEqual([ACCOUNT_A, ACCOUNT_A, ACCOUNT_A, ACCOUNT_B]);
    expect(logged.mock.calls).toEqual([
      ["removal sign-out failed", { code: "SIGN_IN_FOLLOW_UP_PENDING", accountId: ACCOUNT_A }],
    ]);
  });

  it("keeps the removal and warns when the sign-in service cannot be set up", async () => {
    installIdentity();
    identity.throwRuntime = true;
    familyAnswer(removedFamily([ACCOUNT_A]));
    const result = await archive();
    expect(result).toMatchObject({ state: "success", code: "SIGN_IN_FOLLOW_UP_PENDING" });
    expect(logged).toHaveBeenCalledTimes(1);
  });
});

describe("sending a removal again after an unknown outcome (data safety U3, BR8.2)", () => {
  it("sends the same key both times, and the repeated send ends the sign-ins and leads to the result page", async () => {
    const harness = installIdentity();
    const answer = vi
      .spyOn(requestWorld.ports.admin, "execute")
      .mockRejectedValueOnce(new RetryableDoubleFailure("connection lost"))
      .mockResolvedValue(removedFamily([ACCOUNT_A]) as never);
    const first = await archive();
    expect(first.message).toBe(UNKNOWN_OUTCOME);
    expect(first.message).not.toMatch(/semmi sem változott/);
    expect(bannedIds(harness.admin)).toEqual([]);
    const second = await archive();
    expect(second).toMatchObject({ state: "success", message: "A család eltávolítva." });
    expect(second.resultPath).toContain("allapot=eltavolitva");
    expect(bannedIds(harness.admin)).toEqual([ACCOUNT_A]);
    // The form sends the same content both times, so the database sees one request (the key is the form's field).
    expect(answer.mock.calls).toHaveLength(2);
    expect(answer.mock.calls[1]?.[0]).toEqual(answer.mock.calls[0]?.[0]);
  });

  it("repeating a removal that already finished replays the stored answer, with the same follow-up", async () => {
    const harness = installIdentity();
    familyAnswer(removedFamily([ACCOUNT_A]));
    const first = await archive();
    const second = await archive();
    expect(second).toEqual(first);
    expect(bannedIds(harness.admin)).toEqual([ACCOUNT_A, ACCOUNT_A]);
  });
});

describe("a removal that did not happen (NFR4.5)", () => {
  it("says the outcome is unknown after an unexpected error on a family, and logs no database text", async () => {
    const harness = installIdentity();
    vi.spyOn(requestWorld.ports.admin, "execute").mockRejectedValue(
      new Error("relation todo_tasks does not exist"),
    );
    const result = await archive();
    expect(["retryable", "terminal"]).toContain(result.state);
    expect(result.message).toBe(UNKNOWN_OUTCOME);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("todo_tasks");
    expect(result.resultPath).toBeUndefined();
    expect(logged.mock.calls).toEqual([
      ["removal failed", { operation: "family_archive", code: result.code, requestId: KEY }],
    ]);
    expect(harness.admin.calls).toEqual([]);
  });

  it("says the outcome is unknown after an unexpected error on a parent", async () => {
    const harness = installIdentity();
    vi.spyOn(requestWorld.ports.directory, "removeParent").mockRejectedValue(
      new Error("relation todo_tasks does not exist"),
    );
    const result = await removeParent();
    expect(result.message).toBe(UNKNOWN_OUTCOME);
    expect(logged.mock.calls).toEqual([
      ["removal failed", { operation: "parent_remove", code: result.code, requestId: KEY }],
    ]);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("todo_tasks");
    expect(harness.admin.calls).toEqual([]);
  });

  it.each([
    ["SELF_REMOVAL", "Ezt egy másik főadminisztrátornak kell elvégeznie"],
    ["last_super_admin", "Az utolsó főadminisztrátor nem távolítható el."],
  ])("words the refusal %s and ends no sign-in", async (code, message) => {
    const harness = installIdentity();
    familyAnswer({ state: "conflict", code });
    expect(await archive()).toMatchObject({ state: "conflict", message });
    requestWorld.ports.directory.removeAnswer = { state: "conflict", code };
    expect(await removeParent()).toMatchObject({ state: "conflict", message });
    expect(harness.admin.calls).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("carries the groups that lost their coordinator to the result page, as ids only", async () => {
    installIdentity();
    familyAnswer({
      state: "success",
      data: {
        completed: true,
        removal: {
          ...familyReport([]),
          groupsLeftWithoutCoordinator: [{ groupId: GROUP, groupName: "Kerti kör" }],
        },
      },
    });
    const result = await archive();
    expect(result.resultPath).toBe(
      `/admin/nyilvantartasok/${FAMILY}/eltavolitas/eredmeny?allapot=eltavolitva&csoport=${GROUP}`,
    );
  });

  it("leaves the archiving of any other record as it was", async () => {
    const harness = installIdentity();
    const answer = familyAnswer({ state: "success", data: { completed: true } });
    expect(await archive(familyForm("group"))).toMatchObject({
      state: "success",
      message: "Az elem archiválva.",
    });
    answer.mockRejectedValue(new Error("down"));
    const failed = await archive(familyForm("group"));
    expect(failed.message).not.toBe(UNKNOWN_OUTCOME);
    expect(harness.admin.calls).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("erasing removed members' sign-in users after the answer (data safety U2, BR5.3, BR5.4)", () => {
  const ERASURE_A = "eeeeeeee-0000-4000-8000-00000000000a";
  const ERASURE_B = "eeeeeeee-0000-4000-8000-00000000000b";
  const PENDING_ONE =
    "1 bejelentkezési cím törlése még nem sikerült; ezek az Adatvédelem oldalon újrapróbálhatók.";

  /** Deleting the listed users fails as unavailable; every other call succeeds. */
  function installErasing(failing: readonly string[] = []) {
    const admin: FakeAdmin = fakeAdmin(
      { sessions_remove: () => envelope("success", "ok") },
      { deleteUser: async (id) => (failing.includes(id) ? unavailable : ok(null)) },
    );
    const events = recordingEvents();
    identity.runtime = { admin, events };
    return { admin, events };
  }
  const deletedIds = (admin: FakeAdmin) =>
    admin.calls.filter((call) => call.name === "deleteUser").map((call) => call.args[0]);
  const answered = (admin: FakeAdmin) =>
    admin.calls
      .filter((call) => call.name.startsWith("erasure_"))
      .map((call) => [call.name, (call.args[0] as { p_erasure_id: string }).p_erasure_id]);
  const parentErasing = (erasures: readonly { erasureId: string; userId: string }[]) => {
    const removed = removedParent(PARENT, [ACCOUNT_A]);
    requestWorld.ports.directory.removeAnswer = {
      state: "success",
      data: { ...removed, removal: { ...removed.removal, erasures } },
    };
  };
  const runLifecycle = async () =>
    (await import("../../app/admin/advanced-actions.ts")).runLifecycleAction(
      { state: "initial" },
      form({ familyId: FAMILY, expectedVersion: "3", idempotencyKey: KEY, confirmed: "yes" }),
    );
  const retry = async () =>
    (await import("../../app/admin/advanced-actions.ts")).retryErasureAction(
      { state: "initial" },
      form({ erasureId: ERASURE_A, idempotencyKey: `erasure-${ERASURE_A}-0` }),
    );

  it("deletes the sign-in user of a parent removed alone, after the sign-out, and says only that it succeeded", async () => {
    const harness = installErasing();
    parentErasing([{ erasureId: ERASURE_A, userId: ACCOUNT_A }]);
    const result = await removeParent();
    expect(result.message).toBe("A szülő eltávolítva.");
    expect(result.resultPath).not.toContain("torles");
    expect(harness.admin.calls.map((call) => call.name)).toEqual([
      "setBan",
      "sessions_remove",
      "deleteUser",
      "erasure_done",
    ]);
    expect(answered(harness.admin)).toEqual([["erasure_done", ERASURE_A]]);
  });

  it("says how many addresses are not erased yet and that they are on the data protection page", async () => {
    const harness = installErasing([ACCOUNT_A]);
    parentErasing([{ erasureId: ERASURE_A, userId: ACCOUNT_A }]);
    const result = await removeParent();
    expect(result).toMatchObject({
      state: "success",
      message: `A szülő eltávolítva. ${PENDING_ONE}`,
    });
    expect(result.resultPath).toContain("&torles=1");
    expect(answered(harness.admin)).toEqual([["erasure_failed", ERASURE_A]]);
    expect(JSON.stringify(result)).not.toContain("@");
  });

  it("keeps every erasure pending when the sign-in service cannot be set up, and logs a code and a count only", async () => {
    installErasing();
    identity.throwRuntime = true;
    const removed = removedParent(PARENT, []);
    requestWorld.ports.directory.removeAnswer = {
      state: "success",
      data: {
        ...removed,
        removal: {
          ...removed.removal,
          erasures: [
            { erasureId: ERASURE_A, userId: ACCOUNT_A },
            { erasureId: ERASURE_B, userId: ACCOUNT_B },
          ],
        },
      },
    };
    const result = await removeParent();
    expect(result.message).toContain("2 bejelentkezési cím törlése még nem sikerült");
    expect(logged.mock.calls).toEqual([
      ["erasure run failed", { code: "ERASURE_RUN_FAILED", count: 2 }],
    ]);
  });

  it("deletes the sign-in users of a run and adds the pending count to its success message", async () => {
    const harness = installErasing([ACCOUNT_B]);
    vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({
      state: "success",
      data: {
        familyId: FAMILY,
        state: "anonymized",
        auditEvidenceId: "audit-run",
        erasures: [
          { erasureId: ERASURE_A, userId: ACCOUNT_A },
          { erasureId: ERASURE_B, userId: ACCOUNT_B },
        ],
      },
    } as never);
    const result = await runLifecycle();
    expect(result).toMatchObject({
      state: "success",
      message: `${LIFECYCLE_TEXTS.success.anonymized} ${PENDING_ONE}`,
    });
    expect(deletedIds(harness.admin)).toEqual([ACCOUNT_A, ACCOUNT_B]);
  });

  it("deletes nothing when the run did not happen", async () => {
    const harness = installErasing();
    vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({
      state: "conflict",
      code: "LIFECYCLE_BLOCKED",
    } as never);
    expect(await runLifecycle()).toMatchObject({ state: "conflict" });
    expect(harness.admin.calls).toEqual([]);
  });

  it("a retry answers erased once the sign-in user is deleted", async () => {
    const harness = installErasing();
    const execute = vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({
      state: "success",
      data: { target: { erasureId: ERASURE_A, userId: ACCOUNT_A } },
    } as never);
    expect(await retry()).toEqual({
      state: "success",
      code: "ERASURE_DONE",
      message: "A bejelentkezési cím törölve.",
    });
    expect(execute.mock.calls[0]![0]).toMatchObject({
      operation: "lifecycle.retry",
      payload: { id: ERASURE_A },
    });
    expect(answered(harness.admin)).toEqual([["erasure_done", ERASURE_A]]);
  });

  it("a retry answers still pending when the deletion fails again", async () => {
    const harness = installErasing([ACCOUNT_A]);
    vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({
      state: "success",
      data: { target: { erasureId: ERASURE_A, userId: ACCOUNT_A } },
    } as never);
    expect(await retry()).toEqual({
      state: "conflict",
      code: "ERASURE_PENDING",
      message: "A bejelentkezési cím törlése most sem sikerült; később újrapróbálható.",
    });
    expect(answered(harness.admin)).toEqual([["erasure_failed", ERASURE_A]]);
  });

  it("a retry of an erasure that is already done answers erased and calls nothing", async () => {
    const harness = installErasing();
    vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({
      state: "success",
      data: { target: null },
    } as never);
    expect(await retry()).toMatchObject({ state: "success", code: "ERASURE_DONE" });
    expect(harness.admin.calls).toEqual([]);
  });

  it("a refused retry deletes nothing", async () => {
    const harness = installErasing();
    vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({ state: "denied" } as never);
    expect(await retry()).toMatchObject({ state: "denied" });
    expect(harness.admin.calls).toEqual([]);
  });
});
