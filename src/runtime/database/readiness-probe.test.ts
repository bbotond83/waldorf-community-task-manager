import assert from "node:assert/strict";
import { createServer } from "node:net";
import { describe, it } from "node:test";
import { resetDatabaseClientForTests } from "./client.ts";
import {
  createReadinessProbe,
  getReadinessProbe,
  READINESS_REUSE_MS,
  READINESS_TIMEOUT_MS,
  resetReadinessProbeForTests,
  type ReadinessProbeDeps,
} from "./readiness-probe.ts";

/**
 * A hand-driven clock and timer, so the five-second timeout and the 30-second reuse are tested without waiting and
 * without the runner's own fake timers (the tests run under both node:test and Vitest).
 */
function fakeClock() {
  let now = 0;
  const timers = new Map<number, { at: number; callback: () => void }>();
  let next = 1;
  return {
    now: () => now,
    setTimer: (callback: () => void, milliseconds: number) => {
      const id = next++;
      timers.set(id, { at: now + milliseconds, callback });
      return id;
    },
    clearTimer: (handle: unknown) => void timers.delete(handle as number),
    advance(milliseconds: number) {
      now += milliseconds;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.callback();
        }
      }
    },
    pending: () => timers.size,
  };
}

function probeWith(ask: ReadinessProbeDeps["ask"]) {
  const clock = fakeClock();
  let calls = 0;
  const probe = createReadinessProbe({
    ask: () => {
      calls += 1;
      return ask();
    },
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { probe, clock, calls: () => calls };
}

describe("database readiness probe (NFR4.9, NFR6.3)", () => {
  it("answers ok when the database says the migrations are applied, and clears its timer", async () => {
    const { probe, clock } = probeWith(async () => true);
    assert.equal(await probe.check(), "ok");
    assert.equal(clock.pending(), 0);
  });

  it("answers unavailable on a database error or a false answer, never with the server's text", async () => {
    const failing = probeWith(async () => {
      throw new Error("connection to db.example.test refused: password authentication failed");
    });
    const answer = await failing.probe.check();
    assert.equal(answer, "unavailable");
    assert.doesNotMatch(JSON.stringify(answer), /example|password/);
    assert.equal(await probeWith(async () => false).probe.check(), "unavailable");
  });

  it("answers timeout when the database does not answer within five seconds", async () => {
    const { probe, clock } = probeWith(() => new Promise<boolean>(() => undefined));
    const pending = probe.check();
    clock.advance(READINESS_TIMEOUT_MS - 1);
    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    assert.equal(settled, false, "still waiting just before five seconds");
    clock.advance(1);
    assert.equal(await pending, "timeout");
  });

  it("reuses the last answer within 30 seconds without asking again", async () => {
    const { probe, clock, calls } = probeWith(async () => true);
    assert.equal(await probe.check(), "ok");
    clock.advance(READINESS_REUSE_MS - 1);
    assert.equal(await probe.check(), "ok");
    assert.equal(calls(), 1);
  });

  it("asks again once 30 seconds have passed", async () => {
    let ready = true;
    const { probe, clock, calls } = probeWith(async () => ready);
    assert.equal(await probe.check(), "ok");
    ready = false;
    clock.advance(READINESS_REUSE_MS);
    assert.equal(await probe.check(), "unavailable");
    assert.equal(calls(), 2);
  });

  it("lets concurrent callers share one question in flight", async () => {
    let answer: (value: boolean) => void = () => undefined;
    const { probe, calls } = probeWith(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const all = Promise.all([probe.check(), probe.check(), probe.check()]);
    answer(true);
    assert.deepEqual(await all, ["ok", "ok", "ok"]);
    assert.equal(calls(), 1);
  });

  it("reuses a failed answer too, so a struggling database is not asked again at once", async () => {
    const { probe, clock, calls } = probeWith(async () => {
      throw new Error("down");
    });
    assert.equal(await probe.check(), "unavailable");
    clock.advance(1_000);
    assert.equal(await probe.check(), "unavailable");
    assert.equal(calls(), 1);
  });

  it("the instance probe answers unavailable without a valid configuration, and when nothing listens", async () => {
    resetReadinessProbeForTests();
    assert.equal(await getReadinessProbe({ SUPABASE_URL: "" }).check(), "unavailable");
    resetReadinessProbeForTests();
    resetDatabaseClientForTests();
    // A local port that is closed again at once: the data API call fails fast and is reduced to one word.
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const probe = getReadinessProbe({
      SUPABASE_URL: `http://127.0.0.1:${port}`,
      SUPABASE_ANON_KEY: "invented-public-key-for-tests",
      APP_SESSION_SECRET: "invented-session-secret-for-tests-0123456789",
    });
    assert.equal(getReadinessProbe(), probe, "one probe per server instance");
    assert.equal(await probe.check(), "unavailable");
    resetReadinessProbeForTests();
    resetDatabaseClientForTests();
  });
});
