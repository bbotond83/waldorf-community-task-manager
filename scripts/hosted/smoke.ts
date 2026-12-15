import { COPY } from "../../src/identity/copy.ts";
import { runAsCommand, type Log } from "../db/common.ts";

/**
 * The hosted smoke check run after every release (free hosting, FR9.1, NFR6.1, NFR2.10; cicd-pipeline.md "Hosted
 * smoke check steps"). It talks to the hosted site the way a browser without JavaScript does, so it needs no browser:
 *
 * 1. the readiness address answers ready with `database: ok`;
 * 2. the home page answers (the privacy notice page comes with Piece 2; the skip is printed);
 * 3. the migrations are checked by the workflow's `db:migrate:hosted --check` step, not here (printed);
 * 4. the smoke account signs in through the app's own sign-in form; one warm-up load of the signed-in home page is
 *    discarded, five loads are timed and the median must be under 3 seconds;
 * 5. a password attempt sent straight to the sign-in service without the server-only key is refused;
 * 6. last, the lockout account (never signed in successfully, by anyone) gets up to six wrong passwords through the
 *    app; the step passes when the final attempt shows the lockout message, also when an earlier run locked it.
 *
 * The whole check has a five-minute budget. The output is step names, pass or fail and timings only: no address,
 * password, cookie or server text.
 */
export const SMOKE_BUDGET_MS = 5 * 60 * 1000;
export const REQUEST_TIMEOUT_MS = 30_000;
export const MEDIAN_LIMIT_MS = 3_000;
export const TIMED_LOADS = 5;
export const LOCKOUT_ATTEMPTS = 6;
/** An invented wrong password; the lockout account's real password is never used by any step. */
const WRONG_PASSWORD = ["smoke", "wrong", "password", "7"].join("-");

export type FetchInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string | FormData;
  redirect?: "manual" | "follow";
  signal?: AbortSignal;
};
export type Fetch = (url: string, init?: FetchInit) => Promise<Response>;

export interface SmokeDeps {
  environment: Readonly<Record<string, string | undefined>>;
  fetch: Fetch;
  now: () => number;
  log: Log;
  requestTimeoutMs?: number;
  budgetMs?: number;
}

export function defaultSmokeDeps(): SmokeDeps {
  return {
    environment: process.env,
    fetch: (url, init) => fetch(url, init as RequestInit),
    now: () => performance.now(),
    log: (line) => console.log(line),
  };
}

class StepFailure extends Error {}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The hidden fields React renders into a server-action form, so the form also works without JavaScript. */
export function hiddenFormFields(html: string): [string, string][] {
  const fields: [string, string][] = [];
  for (const match of html.matchAll(/<input\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/type="hidden"/i.test(tag)) continue;
    const name = /name="([^"]*)"/i.exec(tag)?.[1];
    if (!name?.startsWith("$ACTION")) continue;
    const value = /value="([^"]*)"/i.exec(tag)?.[1] ?? "";
    fields.push([name, decodeEntities(value)]);
  }
  return fields;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** `name=value` pairs of the Set-Cookie headers, for the next request; never printed. */
function cookiesOf(response: Response): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const all = headers.getSetCookie?.() ?? [];
  return all.map((cookie) => cookie.split(";")[0]!).join("; ");
}

export async function main(
  _argv: readonly string[] = [],
  deps: SmokeDeps = defaultSmokeDeps(),
): Promise<number> {
  void _argv; // the command takes no options; the parameter keeps the shape the other commands share
  const env = deps.environment;
  const budgetMs = deps.budgetMs ?? SMOKE_BUDGET_MS;
  const requestTimeoutMs = deps.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const started = deps.now();
  const missing = [
    "APP_PUBLIC_URL",
    "SUPABASE_URL",
    "SMOKE_EMAIL",
    "SMOKE_PASSWORD",
    "SMOKE_LOCKOUT_EMAIL",
  ].filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    deps.log(`smoke settings fail missing=${missing.join(",")}`);
    return 1;
  }
  const app = new URL(env.APP_PUBLIC_URL!.trim()).origin;
  const signInService = new URL(env.SUPABASE_URL!.trim()).origin;

  /** One request with its own timeout, inside the total budget. */
  const request = async (url: string, init: FetchInit = {}) => {
    const left = budgetMs - (deps.now() - started);
    if (left <= 0) throw new StepFailure("the five-minute budget is used up");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(requestTimeoutMs, left));
    try {
      return await deps.fetch(url, { redirect: "manual", ...init, signal: controller.signal });
    } catch {
      throw new StepFailure(controller.signal.aborted ? "no answer in time" : "no answer");
    } finally {
      clearTimeout(timer);
    }
  };

  /** Fills and sends the app's sign-in form the way a browser without JavaScript does. */
  const signInThroughApp = async (email: string, password: string) => {
    const page = await request(`${app}/bejelentkezes`);
    if (page.status !== 200) throw new StepFailure(`the sign-in page answered ${page.status}`);
    const fields = hiddenFormFields(await page.text());
    if (!fields.some(([name]) => name.startsWith("$ACTION")))
      throw new StepFailure("the sign-in form has no action fields");
    const form = new FormData();
    for (const [name, value] of fields) form.append(name, value);
    form.append("email", email);
    form.append("password", password);
    const cookie = cookiesOf(page);
    return request(`${app}/bejelentkezes`, {
      method: "POST",
      body: form,
      headers: cookie ? { Cookie: cookie } : {},
    });
  };

  const steps: [string, () => Promise<string>][] = [
    [
      "readiness",
      async () => {
        const response = await request(`${app}/api/readiness`);
        const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        if (response.status !== 200 || body.status !== "ready" || body.database !== "ok")
          throw new StepFailure(`not ready (${response.status})`);
        return "";
      },
    ],
    [
      "home page",
      async () => {
        const response = await request(`${app}/`);
        if (response.status !== 200) throw new StepFailure(`answered ${response.status}`);
        return "privacy page skipped until Piece 2";
      },
    ],
    ["migrations", async () => "checked by the db:migrate:hosted --check step"],
    [
      "sign-in and page speed",
      async () => {
        const response = await signInThroughApp(env.SMOKE_EMAIL!.trim(), env.SMOKE_PASSWORD!);
        const session = cookiesOf(response);
        if (response.status < 300 || response.status > 399 || !session)
          throw new StepFailure(`the sign-in was not accepted (${response.status})`);
        const load = async () => {
          const before = deps.now();
          // Some roles are sent from "/" to their own start page; the redirects stay on this site and are timed too.
          let url = `${app}/`;
          let page = await request(url, { headers: { Cookie: session } });
          for (let hop = 0; hop < 3 && page.status >= 300 && page.status <= 399; hop++) {
            const next = new URL(page.headers.get("location") ?? "", url);
            if (next.origin !== new URL(app).origin || next.pathname === "/bejelentkezes")
              throw new StepFailure("the signed-in page sent the visitor away from the app");
            url = next.href;
            page = await request(url, { headers: { Cookie: session } });
          }
          await page.text();
          if (page.status !== 200) throw new StepFailure(`the home page answered ${page.status}`);
          return Math.round(deps.now() - before);
        };
        await load(); // warm-up, not counted
        const times: number[] = [];
        for (let index = 0; index < TIMED_LOADS; index++) times.push(await load());
        const middle = median(times);
        const summary = `times=${times.join(",")} ms median=${middle} ms`;
        if (middle >= MEDIAN_LIMIT_MS) throw new StepFailure(`too slow, ${summary}`);
        return summary;
      },
    ],
    [
      "direct sign-in without key",
      async () => {
        const response = await request(`${signInService}/auth/v1/token?grant_type=password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: env.SMOKE_EMAIL!.trim(), password: WRONG_PASSWORD }),
        });
        await response.text().catch(() => "");
        if (response.status !== 401 && response.status !== 403)
          throw new StepFailure(`the sign-in service answered ${response.status} without a key`);
        return `refused (${response.status})`;
      },
    ],
    [
      "lockout",
      async () => {
        for (let attempt = 1; attempt <= LOCKOUT_ATTEMPTS; attempt++) {
          const response = await signInThroughApp(env.SMOKE_LOCKOUT_EMAIL!.trim(), WRONG_PASSWORD);
          if (response.status >= 300 && response.status <= 399)
            throw new StepFailure("a wrong password was accepted");
          const page = await response.text();
          if (page.includes(COPY.signIn.locked)) return `locked after attempt ${attempt}`;
        }
        throw new StepFailure(`no lockout message after ${LOCKOUT_ATTEMPTS} attempts`);
      },
    ],
  ];

  let failed = false;
  for (const [name, run] of steps) {
    const stepStarted = deps.now();
    try {
      if (deps.now() - started >= budgetMs)
        throw new StepFailure("the five-minute budget is used up");
      const note = await run();
      deps.log(
        `smoke ${name} pass ${Math.round(deps.now() - stepStarted)} ms${note ? ` ${note}` : ""}`,
      );
    } catch (error) {
      failed = true;
      const reason = error instanceof StepFailure ? error.message : "unexpected error";
      deps.log(`smoke ${name} fail ${Math.round(deps.now() - stepStarted)} ms ${reason}`);
      // Later steps depend on a reachable site; a budget overrun ends the check.
      if (name === "readiness" || reason.includes("budget")) break;
    }
  }
  deps.log(`smoke ${failed ? "failed" : "passed"} total ${Math.round(deps.now() - started)} ms`);
  return failed ? 1 : 0;
}

await runAsCommand(import.meta, () => main(process.argv.slice(2)));
