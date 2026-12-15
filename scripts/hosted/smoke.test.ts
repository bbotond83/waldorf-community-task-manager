import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COPY } from "../../src/identity/copy.ts";
import { hiddenFormFields, main, median, type FetchInit, type SmokeDeps } from "./smoke.ts";

const APP = "https://app.example.test";
const SERVICE = "https://project.example.test";
const SMOKE_PASSWORD = ["smoke", "account", "password", "1"].join("-");
const ENVIRONMENT = {
  APP_PUBLIC_URL: APP,
  SUPABASE_URL: SERVICE,
  SMOKE_EMAIL: "smoke@example.test",
  SMOKE_PASSWORD,
  SMOKE_LOCKOUT_EMAIL: "lockout@example.test",
};
const FORM_HTML = `<form><input type="hidden" name="$ACTION_REF_1"/><input type="hidden" name="$ACTION_1:0" value="{&quot;id&quot;:&quot;abc&quot;}"/><input name="email"/></form>`;

type Options = {
  ready?: Record<string, unknown>;
  loadMs?: number;
  directStatus?: number;
  /** How many wrong attempts pass before the lockout message appears; 0 means already locked. */
  lockAfter?: number | "never";
  environment?: Record<string, string>;
  budgetMs?: number;
  /** Where "/" sends a signed-in visitor, as a role's own start page does. */
  homeRedirect?: string;
};

function world(options: Options = {}) {
  const lines: string[] = [];
  const requests: { url: string; init?: FetchInit }[] = [];
  let clock = 0;
  let wrongAttempts = 0;
  let loading = false;
  const deps: SmokeDeps = {
    environment: options.environment ?? ENVIRONMENT,
    now: () => clock,
    log: (line) => lines.push(line),
    budgetMs: options.budgetMs,
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (url === `${APP}/api/readiness`)
        return Response.json(options.ready ?? { status: "ready", marker: "m", database: "ok" });
      if (url === `${SERVICE}/auth/v1/token?grant_type=password`)
        return new Response("{}", { status: options.directStatus ?? 401 });
      if (url === `${APP}/bejelentkezes` && init?.method === "POST") {
        const form = init.body as FormData;
        if (form.get("password") === SMOKE_PASSWORD) {
          const headers = new Headers({ Location: "/" });
          headers.append("set-cookie", "session=signed-value; Path=/; HttpOnly");
          return new Response(null, { status: 303, headers });
        }
        wrongAttempts += 1;
        const limit = options.lockAfter ?? 5;
        const locked = limit !== "never" && wrongAttempts > limit;
        return new Response(locked ? COPY.signIn.locked : COPY.signIn.invalid, { status: 200 });
      }
      if (url === `${APP}/bejelentkezes`) return new Response(FORM_HTML, { status: 200 });
      loading = url === `${APP}/` && Boolean(init?.headers && "Cookie" in init.headers);
      if (loading) clock += options.loadMs ?? 100;
      if (loading && options.homeRedirect)
        return new Response(null, { status: 307, headers: { Location: options.homeRedirect } });
      return new Response("<html></html>", { status: 200 });
    },
  };
  return { deps, lines, requests };
}

const text = (lines: readonly string[]) => lines.join("\n");

describe("hosted smoke check (FR9.1, NFR6.1, NFR2.10)", () => {
  it("passes every step and prints names, results and timings only", async () => {
    const w = world();
    assert.equal(await main([], w.deps), 0);
    const output = text(w.lines);
    for (const step of [
      "readiness",
      "home page",
      "migrations",
      "sign-in and page speed",
      "direct sign-in without key",
      "lockout",
    ]) {
      assert.match(output, new RegExp(`smoke ${step} pass`), step);
    }
    assert.match(output, /privacy page skipped until Piece 2/);
    assert.match(output, /smoke passed total/);
    assert.match(output, /times=100,100,100,100,100 ms median=100 ms/);
  });

  it("fails and stops when readiness is not ready", async () => {
    const w = world({ ready: { status: "not-ready", database: "unavailable" } });
    assert.equal(await main([], w.deps), 1);
    assert.match(text(w.lines), /smoke readiness fail/);
    assert.equal(w.requests.length, 1, "nothing else is tried against an unready site");
  });

  it("fails when the median is 3 seconds or more, and the warm-up load is not counted", async () => {
    const slow = world({ loadMs: 3_000 });
    assert.equal(await main([], slow.deps), 1);
    assert.match(
      text(slow.lines),
      /sign-in and page speed fail .*too slow, times=3000,3000,3000,3000,3000/,
    );
    const loads = slow.requests.filter(
      (r) => r.url === `${APP}/` && r.init?.headers && "Cookie" in r.init.headers,
    );
    assert.equal(loads.length, 6, "one warm-up and five timed loads");
    assert.equal(median([1, 9, 2, 3, 100]), 3);
    assert.equal(median([1, 2, 3, 4]), 2.5);
  });

  it("fails when the sign-in service accepts a direct attempt without the key", async () => {
    const w = world({ directStatus: 400 });
    assert.equal(await main([], w.deps), 1);
    assert.match(text(w.lines), /direct sign-in without key fail .*answered 400/);
  });

  it("passes the lockout step when the account is already locked, and when the sixth attempt locks it", async () => {
    const already = world({ lockAfter: 0 });
    assert.equal(await main([], already.deps), 0);
    assert.match(text(already.lines), /locked after attempt 1/);
    const fresh = world({ lockAfter: 5 });
    assert.equal(await main([], fresh.deps), 0);
    assert.match(text(fresh.lines), /locked after attempt 6/);
  });

  it("fails the lockout step when no lockout message ever shows", async () => {
    const w = world({ lockAfter: "never" });
    assert.equal(await main([], w.deps), 1);
    assert.match(text(w.lines), /lockout fail .*no lockout message after 6 attempts/);
  });

  it("prints no address, password or cookie", async () => {
    const w = world();
    await main([], w.deps);
    const output = text(w.lines);
    for (const secret of ["example.test", SMOKE_PASSWORD, "signed-value", "$ACTION"]) {
      assert.equal(output.includes(secret), false, secret);
    }
  });

  it("enforces the five-minute total budget and names missing settings", async () => {
    const w = world({ loadMs: 100_000 });
    assert.equal(await main([], w.deps), 1);
    assert.match(text(w.lines), /budget is used up/);
    const small = world({ budgetMs: 0 });
    assert.equal(await main([], small.deps), 1);
    assert.match(text(small.lines), /readiness fail .*budget/);
    const missing = world({ environment: { APP_PUBLIC_URL: APP } });
    assert.equal(await main([], missing.deps), 1);
    assert.match(text(missing.lines), /smoke settings fail missing=SUPABASE_URL,SMOKE_EMAIL/);
  });

  it("follows a signed-in redirect to the role's start page, but not to the sign-in page or elsewhere", async () => {
    const own = world({ homeRedirect: "/admin" });
    assert.equal(await main([], own.deps), 0);
    assert.ok(own.requests.some((r) => r.url === `${APP}/admin` && r.init?.headers));
    for (const homeRedirect of ["/bejelentkezes", "https://elsewhere.example.test/"]) {
      const away = world({ homeRedirect });
      assert.equal(await main([], away.deps), 1);
      assert.match(text(away.lines), /sent the visitor away from the app/);
    }
  });

  it("reads the hidden action fields of the sign-in form", () => {
    assert.deepEqual(hiddenFormFields(FORM_HTML), [
      ["$ACTION_REF_1", ""],
      ["$ACTION_1:0", '{"id":"abc"}'],
    ]);
  });
});
