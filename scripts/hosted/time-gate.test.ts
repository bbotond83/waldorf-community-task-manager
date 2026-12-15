import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budapestClock, decideTimeGate, main, type TimeGateDeps } from "./time-gate.ts";

// Fixed instants only; the tests never read today's date. Budapest is UTC+1 in winter and UTC+2 in summer.
const at = (iso: string) => new Date(iso);

describe("Budapest time gate (FR3.1, FR3.5, NFR4.2)", () => {
  it("lets the winter line through at 07:00 Budapest in winter, and the summer line in summer", () => {
    assert.equal(decideTimeGate("daily", "winter", at("2026-12-11T06:03:00Z")).run, true);
    assert.equal(decideTimeGate("daily", "summer", at("2026-07-10T05:03:00Z")).run, true);
    const friday = at("2026-12-11T11:03:00Z");
    assert.equal(decideTimeGate("friday_noon", "winter", friday).run, true);
    assert.equal(decideTimeGate("friday_noon", "summer", at("2026-07-10T10:03:00Z")).run, true);
    assert.equal(budapestClock(at("2026-12-11T06:03:00Z")).time, "07:03");
    assert.equal(budapestClock(at("2026-07-10T05:03:00Z")).time, "07:03");
  });

  it("skips the line that does not match the current offset", () => {
    assert.equal(decideTimeGate("daily", "summer", at("2026-12-11T05:03:00Z")).run, false);
    assert.equal(decideTimeGate("daily", "winter", at("2026-07-10T06:03:00Z")).run, false);
    assert.equal(decideTimeGate("friday_noon", "summer", at("2026-12-11T10:03:00Z")).run, false);
  });

  it("switches on the change weekends: 29 March and 25 October 2026", () => {
    // Before 01:00 UTC on 29 March it is still winter time; after it, summer time.
    assert.equal(budapestClock(at("2026-03-29T00:30:00Z")).offsetHours, 1);
    assert.equal(budapestClock(at("2026-03-29T01:30:00Z")).offsetHours, 2);
    assert.equal(decideTimeGate("daily", "winter", at("2026-03-28T06:03:00Z")).run, true);
    assert.equal(decideTimeGate("daily", "summer", at("2026-03-30T05:03:00Z")).run, true);
    // Summer time ends at 01:00 UTC on 25 October.
    assert.equal(budapestClock(at("2026-10-25T00:30:00Z")).offsetHours, 2);
    assert.equal(budapestClock(at("2026-10-25T01:30:00Z")).offsetHours, 1);
    assert.equal(decideTimeGate("daily", "summer", at("2026-10-24T05:03:00Z")).run, true);
    assert.equal(decideTimeGate("daily", "winter", at("2026-10-26T06:03:00Z")).run, true);
    assert.equal(decideTimeGate("daily", "summer", at("2026-10-26T05:03:00Z")).run, false);
  });

  it("skips friday_noon on any other Budapest weekday", () => {
    const thursday = decideTimeGate("friday_noon", "winter", at("2026-12-10T11:03:00Z"));
    assert.equal(thursday.run, false);
    assert.match(thursday.reason, /not Friday/);
  });

  it("has no gate for deliver, and always runs a hand start", () => {
    assert.equal(decideTimeGate("deliver", "winter", at("2026-07-10T06:07:00Z")).run, true);
    assert.equal(decideTimeGate("friday_noon", "manual", at("2026-12-10T08:00:00Z")).run, true);
  });

  const run = (argv: string[], now: string) => {
    const outputs: Record<string, string> = {};
    const lines: string[] = [];
    const deps: TimeGateDeps = {
      now: () => at(now),
      setOutput: (name, value) => void (outputs[name] = value),
      log: (line) => lines.push(line),
    };
    return { promise: main(argv, deps), outputs, lines };
  };

  it("prints the actual Budapest start time and writes run=true or run=false", async () => {
    const go = run(["--mode", "daily", "--line", "winter"], "2026-12-11T06:03:00Z");
    assert.equal(await go.promise, 0);
    assert.equal(go.outputs.run, "true");
    assert.match(go.lines[0]!, /budapest_start="Friday 07:03"/);
    const skip = run(["--mode", "daily", "--line", "summer"], "2026-12-11T06:03:00Z");
    assert.equal(await skip.promise, 0);
    assert.equal(skip.outputs.run, "false");
    assert.match(skip.lines[0]!, /result=skip/);
  });

  it("refuses an unknown mode or line", async () => {
    assert.equal(
      await run(["--mode", "weekly", "--line", "winter"], "2026-12-11T06:03:00Z").promise,
      1,
    );
    assert.equal(
      await run(["--mode", "daily", "--line", "spring"], "2026-12-11T06:03:00Z").promise,
      1,
    );
  });
});
