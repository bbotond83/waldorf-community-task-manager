import assert from "node:assert/strict";
import test from "node:test";
import type { Scope } from "../access/index.ts";
import type { AdminOperation } from "../application/index.ts";
import { envelope, fakeData, type FakeHandlers } from "../../tests/support/data-fakes.ts";
import { createAdminPort } from "./admin-port.ts";
import { TerminalDataFailure } from "./errors.ts";
import { toErasureTargets } from "./erasures.ts";
import { FINGERPRINT_KEY_SETTING, readFingerprintKey } from "./family-fingerprint.ts";
import { DataGateway } from "./gateway.ts";
import { removeParentRecord } from "./removal.ts";

/**
 * The pending erasures of removed members' sign-in users (data safety U2; BR5.3, BR5.4, BR5.7): the list, the retry and
 * the erasure lists of the removal and run answers. Ids, reasons, dates, counts and failure kinds only.
 */
const id = (n: number) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = "aaaaaaaa-0000-4000-8000-000000000001";
const SCOPE: Scope = { id: ORG, type: "organization", organizationId: ORG };
const KEY = "erasure-key-0001";
const TEST_KEY_HEX = "0123456789abcdef".repeat(4);

function admin(handlers: FakeHandlers) {
  const fake = fakeData(handlers);
  const port = createAdminPort(fake.database, () =>
    readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: TEST_KEY_HEX }),
  );
  const run = (operation: AdminOperation, payload: Record<string, unknown> = {}, key?: string) =>
    port.execute<unknown>({
      actorId: "ignored",
      operation,
      scope: SCOPE,
      payload,
      ...(key ? { idempotencyKey: key } : {}),
    });
  return { fake, run };
}

const PENDING_ROW = {
  erasure_id: id(1),
  reason: "family_anonymised",
  created_at: "2026-12-01T10:00:00+00:00",
  attempts: 2,
  last_attempt_at: "2026-12-01T10:05:00+00:00",
  last_failure: "rejected",
  last_status: 403,
};
const NEW_ROW = {
  erasure_id: id(2),
  reason: "parent_removed",
  created_at: "2026-12-02T09:00:00+00:00",
  attempts: 0,
  last_attempt_at: null,
  last_failure: null,
  last_status: null,
};

test("the list maps each pending erasure with no other field, and none is the empty state", async () => {
  const { fake, run } = admin({
    rpc: () => envelope("success", null, { items: [PENDING_ROW, { ...NEW_ROW, extra: "x" }] }),
  });
  assert.deepEqual(await run("lifecycle.erasures"), {
    state: "success",
    data: {
      items: [
        {
          erasureId: id(1),
          reason: "family_anonymised",
          createdAt: "2026-12-01T10:00:00+00:00",
          attempts: 2,
          lastAttemptAt: "2026-12-01T10:05:00+00:00",
          lastFailure: "rejected",
          lastStatus: 403,
        },
        {
          erasureId: id(2),
          reason: "parent_removed",
          createdAt: "2026-12-02T09:00:00+00:00",
          attempts: 0,
          lastAttemptAt: null,
          lastFailure: null,
          lastStatus: null,
        },
      ],
    },
  });
  assert.deepEqual(
    fake.rpcCalls.map((call) => [call.name, call.args]),
    [["erasure_list", {}]],
  );
  const empty = admin({ rpc: () => envelope("success", null, { items: [] }) });
  assert.deepEqual(await empty.run("lifecycle.erasures"), { state: "empty" });
  const denied = admin({ rpc: () => envelope("denied", "authorization_denied") });
  assert.deepEqual(await denied.run("lifecycle.erasures"), { state: "denied" });
});

test("a list row of an unknown reason or failure kind is a terminal failure, never a guessed row", async () => {
  for (const row of [
    { ...PENDING_ROW, reason: "other" },
    { ...PENDING_ROW, last_failure: "timeout" },
  ]) {
    const { run } = admin({ rpc: () => envelope("success", null, { items: [row] }) });
    await assert.rejects(() => run("lifecycle.erasures"), TerminalDataFailure);
  }
});

test("a retry answers the sign-in user while pending, and no user once done", async () => {
  const pending = admin({
    rpc: () => envelope("success", null, { user_id: id(9), done: false }, id(1)),
  });
  assert.deepEqual(await pending.run("lifecycle.retry", { id: id(1) }, KEY), {
    state: "success",
    data: { target: { erasureId: id(1), userId: id(9) } },
  });
  assert.deepEqual(pending.fake.rpcCalls[0]?.name, "erasure_retry_start");
  assert.deepEqual(pending.fake.rpcCalls[0]?.args, {
    p_idempotency_key: KEY,
    p_erasure_id: id(1),
  });
  const done = admin({ rpc: () => envelope("success", "done", { done: true }, id(1)) });
  assert.deepEqual(await done.run("lifecycle.retry", { id: id(1) }, KEY), {
    state: "success",
    data: { target: null },
  });
});

test("a retry refusal keeps its state, and a malformed id never reaches the database", async () => {
  const denied = admin({ rpc: () => envelope("denied", "authorization_denied") });
  assert.deepEqual(await denied.run("lifecycle.retry", { id: id(1) }, KEY), { state: "denied" });
  const malformed = admin({ rpc: () => envelope("success", null, { done: true }) });
  assert.deepEqual(await malformed.run("lifecycle.retry", { id: "x" }, KEY), { state: "denied" });
  assert.equal(malformed.fake.rpcCalls.length, 0);
  const wrongUser = admin({
    rpc: () => envelope("success", null, { user_id: "not-an-id", done: false }),
  });
  await assert.rejects(
    () => wrongUser.run("lifecycle.retry", { id: id(1) }, KEY),
    TerminalDataFailure,
  );
});

test("the erasure list of an answer: none when absent, ids when well formed, else a terminal failure", () => {
  assert.deepEqual(toErasureTargets(undefined), []);
  assert.deepEqual(toErasureTargets(null), []);
  assert.deepEqual(toErasureTargets([{ erasure_id: id(1), user_id: id(2), extra: "x" }]), [
    { erasureId: id(1), userId: id(2) },
  ]);
  for (const value of [{}, [{ erasure_id: id(1) }], [{ erasure_id: "x", user_id: id(2) }], ["x"]]) {
    assert.throws(() => toErasureTargets(value), TerminalDataFailure);
  }
});

test("a parent removal carries its erasure list; a removal without one reads as before", async () => {
  const report = {
    steps: [],
    ended_account_ids: [id(91)],
    groups_left_without_coordinator: [],
    audit_event_id: id(70),
  };
  const withErasure = fakeData({
    rpc: () =>
      envelope(
        "success",
        null,
        { ...report, erasures: [{ erasure_id: id(5), user_id: id(91) }] },
        id(3),
      ),
  });
  const removed = await removeParentRecord(new DataGateway(withErasure.database), {
    idempotencyKey: KEY,
    id: id(3),
    expectedVersion: 2,
  });
  assert.deepEqual(removed.state === "success" && removed.data.erasures, [
    { erasureId: id(5), userId: id(91) },
  ]);
  const without = fakeData({ rpc: () => envelope("success", null, report, id(3)) });
  const plain = await removeParentRecord(new DataGateway(without.database), {
    idempotencyKey: KEY,
    id: id(3),
    expectedVersion: 2,
  });
  assert.equal(plain.state === "success" && "erasures" in plain.data, false);
});

test("a lifecycle run carries the erasure list of its answer (BR5.1)", async () => {
  const { run } = admin({
    rpc: (name: string) =>
      name === "lifecycle_list"
        ? envelope("success", null, {
            items: [
              {
                family_id: id(1),
                version: 2,
                display_name: "Kitalált család",
                archived_at: "x",
                state: "eligible-anonymize",
                blockers: [],
              },
            ],
          })
        : envelope(
            "success",
            null,
            {
              outcome: "anonymized",
              steps: [],
              erasures: [{ erasure_id: id(5), user_id: id(91) }],
            },
            id(1),
          ),
  });
  const result = await run(
    "lifecycle.run",
    { id: id(1), expectedVersion: 2, confirmed: "yes" },
    KEY,
  );
  assert.deepEqual(result.state === "success" && (result.data as { erasures: unknown }).erasures, [
    { erasureId: id(5), userId: id(91) },
  ]);
});
