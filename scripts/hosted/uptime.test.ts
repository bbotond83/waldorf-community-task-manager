import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { main, type UptimeDeps } from "./uptime.ts";

const ADDRESS = "https://app.example.test";

function run(answer: () => Promise<Response>, extra: Partial<UptimeDeps> = {}) {
  const lines: string[] = [];
  let clock = 0;
  const urls: string[] = [];
  const deps: UptimeDeps = {
    environment: { APP_PUBLIC_URL: ADDRESS },
    fetch: async (url) => {
      urls.push(url);
      return answer();
    },
    now: () => (clock += 40),
    log: (line) => lines.push(line),
    ...extra,
  };
  return { promise: main([], deps), lines, urls };
}
const json =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status });

describe("uptime check (NFR4.8, NFR6.3)", () => {
  it("exits 0 on a ready answer with database ok and prints the response time only", async () => {
    const r = run(json({ status: "ready", marker: "m", database: "ok" }));
    assert.equal(await r.promise, 0);
    assert.deepEqual(r.urls, [`${ADDRESS}/api/readiness`]);
    assert.match(r.lines[0]!, /^uptime ready \d+ ms$/);
    assert.equal(r.lines.join("").includes("example.test"), false);
  });

  it("exits 1 on a not-ready answer", async () => {
    const r = run(json({ status: "not-ready", code: "CONFIG_PRODUCTION_INVALID" }, 503));
    assert.equal(await r.promise, 1);
    assert.match(r.lines[0]!, /not-ready reason=not-ready status=503/);
  });

  it("exits 1 and says database when the database is unavailable", async () => {
    const r = run(json({ status: "not-ready", database: "unavailable" }, 503));
    assert.equal(await r.promise, 1);
    assert.match(r.lines[0]!, /reason=database/);
  });

  it("exits 1 on a timeout", async () => {
    const r = run(() => new Promise<Response>(() => undefined), {
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    });
    assert.equal(await r.promise, 1);
    assert.match(r.lines[0]!, /reason=timeout/);
  });

  it("exits 1 on a non-JSON answer and on a missing address", async () => {
    const html = run(async () => new Response("<html>", { status: 200 }));
    assert.equal(await html.promise, 1);
    assert.match(html.lines[0]!, /reason=not-json/);
    const bare = run(json({}), { environment: {} });
    assert.equal(await bare.promise, 1);
    assert.equal(bare.lines[0], "uptime failed setting=APP_PUBLIC_URL");
    const down = run(async () => {
      throw new Error("ECONNREFUSED");
    });
    assert.equal(await down.promise, 1);
    assert.match(down.lines[0]!, /reason=no-answer/);
  });
});
