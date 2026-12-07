import { beforeEach, expect, it, vi } from "vitest";
import { requestWorld } from "../support/request-world.ts";

/**
 * QA-36-02 and QA-36-06 at the server-action boundary: the optional request reason, and the result of a data
 * protection run, including a repeat of a run that already happened. Invented names only.
 */
const boundary = vi.hoisted(() => ({ revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../../app/_identity/production-request.ts", async () =>
  (await import("../support/request-world.ts")).requestWorldModule(),
);
vi.mock("next/cache", () => ({ revalidatePath: boundary.revalidate }));
import * as parent from "../../app/szulo/actions.ts";
import * as advanced from "../../app/admin/advanced-actions.ts";
import { LIFECYCLE_TEXTS } from "../../src/data/copy.ts";

beforeEach(() => {
  vi.clearAllMocks();
  requestWorld.reset();
});

const initial = { state: "initial" } as const;

function form(values: Record<string, string>) {
  const result = new FormData();
  for (const [key, value] of Object.entries(values)) result.set(key, value);
  return result;
}

const cancellation = (reason: string | undefined) =>
  form({
    id: "duty-assigned",
    assignmentId: "assignment-lampas",
    expectedVersion: "4",
    idempotencyKey: "coverage:qa36:0001",
    ...(reason === undefined ? {} : { reason }),
  });

const swap = (reason: string | undefined) =>
  form({
    id: "duty-assigned",
    assignmentId: "assignment-lampas",
    counterpart: "valid-counterpart:1",
    expectedVersion: "4",
    idempotencyKey: "coverage:qa36:0002",
    ...(reason === undefined ? {} : { reason }),
  });

/** Records what the parent port is asked, then lets the fake world answer as usual. */
function watchParentPort() {
  const port = requestWorld.ports.parent;
  const seen: Record<string, unknown>[] = [];
  for (const method of ["requestCancellation", "requestSwap"] as const) {
    const original = port[method].bind(port);
    vi.spyOn(port, method).mockImplementation(((input: Record<string, unknown>) => {
      seen.push(input);
      return original(input as never);
    }) as never);
  }
  return seen;
}

it.each([
  ["an empty reason", ""],
  ["no reason field at all", undefined],
  ["a reason of only spaces and line breaks", "   \n\t  "],
])("a cancellation with %s is accepted and sends no reason (QA-36-02)", async (_, reason) => {
  requestWorld.signIn("parent");
  const seen = watchParentPort();
  const result = await parent.requestCancellationAction(initial, cancellation(reason));
  expect(result.state).toBe("success");
  expect(result.message).toBe("A lemondási kérelem függő állapotba került.");
  expect(seen).toHaveLength(1);
  expect(seen[0]).not.toHaveProperty("reason");
});

it("a cancellation reason that is given is sent trimmed", async () => {
  requestWorld.signIn("parent");
  const seen = watchParentPort();
  const result = await parent.requestCancellationAction(initial, cancellation("  Beteg lett.  "));
  expect(result.state).toBe("success");
  expect(seen[0]).toMatchObject({ reason: "Beteg lett." });
});

it("a 501-character cancellation reason is refused with the existing message and nothing is sent", async () => {
  requestWorld.signIn("parent");
  const seen = watchParentPort();
  const result = await parent.requestCancellationAction(initial, cancellation("a".repeat(501)));
  expect(result.state).toBe("validation");
  expect(result.fieldErrors).toHaveProperty("reason");
  expect(seen).toHaveLength(0);
  const limit = await parent.requestCancellationAction(initial, cancellation("a".repeat(500)));
  expect(limit.state).toBe("success");
});

it("a swap request with an empty reason is accepted and sends no reason; a long one is still refused (FR2.3)", async () => {
  requestWorld.signIn("parent");
  const seen = watchParentPort();
  const blank = await parent.requestSwapAction(initial, swap(""));
  expect(blank.state).toBe("success");
  expect(seen[0]).not.toHaveProperty("reason");
  const long = await parent.requestSwapAction(initial, swap("b".repeat(501)));
  expect(long.state).toBe("validation");
  expect(long.fieldErrors).toHaveProperty("reason");
  expect(seen).toHaveLength(1);
});

// ------------------------------------------------------------------ QA-36-06: the lifecycle run's result

// Each form is its own request (the test world's application layer refuses a reused key with other content).
let request = 0;
const lifecycleForm = (values: Record<string, string> = {}) =>
  form({
    familyId: "family-departed",
    expectedVersion: "1",
    confirmed: "yes",
    expectedOutcome: "anonymized",
    idempotencyKey: `coverage:lifecycle:qa36-${++request}`,
    familyName: "Bükkfa család",
    ...values,
  });

/** Makes the admin port answer the lifecycle run with the given model. */
function answerRun(data: Record<string, unknown>) {
  vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({
    state: "success",
    data: { familyId: "family-departed", auditEvidenceId: "", steps: [], ...data },
  } as never);
}

it("a run names the family the screen showed and the outcome (FR6.1)", async () => {
  requestWorld.signIn("super_admin");
  answerRun({ state: "deleted" });
  const deleted = await advanced.runLifecycleAction(
    initial,
    lifecycleForm({ expectedOutcome: "deleted" }),
  );
  expect(deleted).toMatchObject({
    state: "success",
    message: "Bükkfa család: törölve",
    outcome: "deleted",
  });
  answerRun({ state: "anonymized" });
  const anonymized = await advanced.runLifecycleAction(initial, lifecycleForm());
  expect(anonymized).toMatchObject({
    state: "success",
    message: "Bükkfa család: anonimizálva",
    outcome: "anonymized",
  });
});

it("a repeat says the run already happened; after a deletion it names no family (FR6.2)", async () => {
  requestWorld.signIn("super_admin");
  answerRun({ state: "deleted", replayed: true });
  const deleted = await advanced.runLifecycleAction(
    initial,
    lifecycleForm({ expectedOutcome: "deleted" }),
  );
  expect(deleted).toMatchObject({
    state: "success",
    message: LIFECYCLE_TEXTS.replayed.deleted,
    outcome: "replayed",
  });
  expect(deleted.message).toMatch(/^A művelet már megtörtént\./);
  expect(deleted.message).not.toContain("Bükkfa");
  answerRun({ state: "anonymized", replayed: true });
  const anonymized = await advanced.runLifecycleAction(initial, lifecycleForm());
  expect(anonymized.message).toBe("A művelet már megtörtént. Bükkfa család: anonimizálva");
});

it("without a family name the run keeps the general result line", async () => {
  requestWorld.signIn("super_admin");
  answerRun({ state: "deleted" });
  const deleted = await advanced.runLifecycleAction(
    initial,
    lifecycleForm({ expectedOutcome: "deleted", familyName: "   " }),
  );
  expect(deleted.message).toBe(LIFECYCLE_TEXTS.success.deleted);
  answerRun({ state: "anonymized", replayed: true });
  const repeat = await advanced.runLifecycleAction(initial, lifecycleForm({ familyName: "" }));
  expect(repeat.message).toBe(LIFECYCLE_TEXTS.replayed.anonymized(undefined));
});

it("a refused run carries no outcome and keeps its refusal text", async () => {
  requestWorld.signIn("super_admin");
  vi.spyOn(requestWorld.ports.admin, "execute").mockResolvedValue({
    state: "invalidated",
    code: "LIFECYCLE_STALE",
  } as never);
  const result = await advanced.runLifecycleAction(initial, lifecycleForm());
  expect(result.state).toBe("invalidated");
  expect(result.message).toBe("A jelölt állapota megváltozott.");
  expect(result).not.toHaveProperty("outcome");
});
