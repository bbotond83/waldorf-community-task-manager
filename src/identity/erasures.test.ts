import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recordingEvents } from "../../tests/support/identity-fakes.ts";
import { createAdminAccess } from "./admin-client.ts";
import { ERASURE_BUDGET_MS, erasureTargets, runErasures, type ErasureTarget } from "./erasures.ts";
import type { FetchLike } from "./service.ts";

/**
 * The erasure runner (data safety U2; BR5.3, BR5.4; P4, R3). The admin access is the real one over a fake network, so
 * each row of the answer mapping is the sign-in service's own answer: ok, 404, 400, 403, 5xx and a timeout.
 */
const SERVICE_KEY = ["service", "credential", "value", "for", "tests", "only"].join("-");
const ERASURE = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const USER = (n: number) => `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, "0")}`;
const target = (n: number): ErasureTarget => ({ erasureId: ERASURE(n), userId: USER(n) });

type Seen = { url: string; method: string; body: unknown };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * A network where deleting a user answers `deletion` and the two database answers answer `recorded` (by default a
 * success; `done` when the erasure was already gone).
 */
function network(
  deletion: () => Response | Promise<Response>,
  recorded: (name: string) => Response = () => json(200, { state: "success", code: null }),
) {
  const seen: Seen[] = [];
  const fetchLike: FetchLike = async (url, init) => {
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    seen.push({ url, method: init?.method ?? "GET", body });
    if (url.includes("/auth/v1/admin/users/")) return deletion();
    return recorded(url.slice(url.lastIndexOf("/") + 1));
  };
  const admin = createAdminAccess({
    url: "http://127.0.0.1:54321",
    serviceKey: SERVICE_KEY,
    schema: "worker_3",
    fetch: fetchLike,
  });
  const events = recordingEvents();
  return { seen, admin, events };
}

const rpcs = (seen: readonly Seen[]) =>
  seen
    .filter((entry) => entry.url.includes("/rest/v1/rpc/"))
    .map((entry) => ({
      name: entry.url.slice(entry.url.lastIndexOf("/") + 1),
      body: entry.body,
    }));

describe("the answer mapping of one sign-in user deletion (BR5.3)", () => {
  it("ok: the user is deleted, the database is told done and the event names the account only", async () => {
    const { admin, events, seen } = network(() => json(200, {}));
    assert.deepEqual(await runErasures([target(1)], { admin, events }), { erased: 1, pending: 0 });
    assert.equal(seen[0]!.method, "DELETE");
    assert.ok(seen[0]!.url.endsWith(`/auth/v1/admin/users/${USER(1)}`));
    assert.deepEqual(rpcs(seen), [{ name: "erasure_done", body: { p_erasure_id: ERASURE(1) } }]);
    assert.deepEqual(events.events, [
      { event: "erasure_done", subject: { account: USER(1) }, code: undefined },
    ]);
  });

  it("404: a user that no longer exists counts as deleted (a retry after a lost answer)", async () => {
    const { admin, events, seen } = network(() => json(404, { error_code: "user_not_found" }));
    assert.deepEqual(await runErasures([target(1)], { admin, events }), { erased: 1, pending: 0 });
    assert.deepEqual(
      rpcs(seen).map((call) => call.name),
      ["erasure_done"],
    );
  });

  for (const status of [400, 403]) {
    it(`${status}: the service refused, so the erasure stays pending as rejected with the status`, async () => {
      const { admin, events, seen } = network(() => json(status, { code: "refused" }));
      assert.deepEqual(await runErasures([target(1)], { admin, events }), {
        erased: 0,
        pending: 1,
      });
      assert.deepEqual(rpcs(seen), [
        {
          name: "erasure_failed",
          body: { p_erasure_id: ERASURE(1), p_kind: "rejected", p_status: status },
        },
      ]);
      assert.deepEqual(events.events, [
        { event: "erasure_failed", subject: { account: USER(1) }, code: "rejected" },
      ]);
    });
  }

  it("5xx: the service was unavailable, so the erasure stays pending as unavailable with no status", async () => {
    const { admin, events, seen } = network(() => json(503, {}));
    assert.deepEqual(await runErasures([target(1)], { admin, events }), { erased: 0, pending: 1 });
    assert.deepEqual(rpcs(seen), [
      {
        name: "erasure_failed",
        body: { p_erasure_id: ERASURE(1), p_kind: "unavailable", p_status: null },
      },
    ]);
    assert.equal(events.events[0]!.code, "unavailable");
  });

  it("timeout: a request that never answers reads as unavailable", async () => {
    const { admin, events, seen } = network(() => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    assert.deepEqual(await runErasures([target(1)], { admin, events }), { erased: 0, pending: 1 });
    assert.deepEqual(
      rpcs(seen).map((call) => (call.body as { p_kind: string }).p_kind),
      ["unavailable"],
    );
  });

  it("a late failure for an erasure that is already done counts as erased", async () => {
    const { admin, events } = network(
      () => json(503, {}),
      () => json(200, { state: "success", code: "done" }),
    );
    assert.deepEqual(await runErasures([target(1)], { admin, events }), { erased: 1, pending: 0 });
    assert.equal(events.events[0]!.event, "erasure_done");
  });

  it("a deletion the database could not record stays pending, with its own event code", async () => {
    const { admin, events } = network(
      () => json(200, {}),
      () => json(503, {}),
    );
    assert.deepEqual(await runErasures([target(1)], { admin, events }), { erased: 0, pending: 1 });
    assert.deepEqual(events.events, [
      { event: "erasure_failed", subject: { account: USER(1) }, code: "not_recorded" },
    ]);
  });
});

describe("the time budget and the counts (P4, NFR: 20 seconds)", () => {
  it("works one user at a time and counts erased and pending", async () => {
    let call = 0;
    const { admin, events, seen } = network(() => {
      call += 1;
      return call === 2 ? json(503, {}) : json(200, {});
    });
    assert.deepEqual(await runErasures([target(1), target(2), target(3)], { admin, events }), {
      erased: 2,
      pending: 1,
    });
    assert.deepEqual(
      seen.filter((entry) => entry.method === "DELETE").map((entry) => entry.url.slice(-12)),
      [USER(1), USER(2), USER(3)].map((user) => user.slice(-12)),
    );
  });

  it("once the budget is used, the rest stay pending with no attempt and no answer to the database", async () => {
    let clock = 0;
    const { admin, events, seen } = network(() => {
      clock += 15_000;
      return json(200, {});
    });
    const summary = await runErasures([target(1), target(2), target(3), target(4)], {
      admin,
      events,
      now: () => clock,
    });
    assert.deepEqual(summary, { erased: 2, pending: 2 });
    assert.equal(seen.filter((entry) => entry.method === "DELETE").length, 2);
    assert.deepEqual(
      rpcs(seen).map((entry) => entry.name),
      ["erasure_done", "erasure_done"],
    );
    assert.equal(events.events.length, 2, "no event for the users left untouched");
  });

  it("the default budget is 20 seconds and an empty list does nothing", async () => {
    assert.equal(ERASURE_BUDGET_MS, 20_000);
    const { admin, events, seen } = network(() => json(200, {}));
    assert.deepEqual(await runErasures([], { admin, events }), { erased: 0, pending: 0 });
    assert.equal(seen.length, 0);
  });
});

describe("reading the erasure list of an admin-access answer", () => {
  it("keeps well-formed ids and leaves out anything else", () => {
    assert.deepEqual(
      erasureTargets([
        { erasure_id: ERASURE(1), user_id: USER(1) },
        { erasure_id: "not-an-id", user_id: USER(2) },
        { erasure_id: ERASURE(3) },
        null,
        "text",
      ]),
      [target(1)],
    );
    assert.deepEqual(erasureTargets(undefined), []);
    assert.deepEqual(erasureTargets({ erasure_id: ERASURE(1) }), []);
  });
});
