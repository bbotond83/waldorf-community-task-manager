import { runAsCommand, type Log } from "../db/common.ts";

/**
 * The uptime check of the hosted site (free hosting, NFR4.8, NFR6.3; monitoring-design.md). One request to the
 * readiness address with a 10-second limit; the exit code is 0 only for a ready answer with `database: ok`. It
 * prints the outcome and the response time, never the address or the answer's text. A Node script rather than curl,
 * because the no-deploy check refuses curl to a non-local address (plan deviation 4).
 */
export const UPTIME_TIMEOUT_MS = 10_000;

export type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

export interface UptimeDeps {
  environment: Readonly<Record<string, string | undefined>>;
  fetch: Fetch;
  now: () => number;
  log: Log;
  timeoutMs?: number;
}

export function defaultUptimeDeps(): UptimeDeps {
  return {
    environment: process.env,
    fetch: (url, init) => fetch(url, init),
    now: () => performance.now(),
    log: (line) => console.log(line),
  };
}

export async function main(
  _argv: readonly string[] = [],
  deps: UptimeDeps = defaultUptimeDeps(),
): Promise<number> {
  void _argv; // the command takes no options; the parameter keeps the shape the other commands share
  const address = deps.environment.APP_PUBLIC_URL?.trim() ?? "";
  let origin: string;
  try {
    origin = new URL(address).origin;
  } catch {
    deps.log("uptime failed setting=APP_PUBLIC_URL");
    return 1;
  }
  const started = deps.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? UPTIME_TIMEOUT_MS);
  const elapsed = () => Math.round(deps.now() - started);
  try {
    const response = await deps.fetch(`${origin}/api/readiness`, { signal: controller.signal });
    let body: Record<string, unknown>;
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      deps.log(`uptime not-ready reason=not-json status=${response.status} ${elapsed()} ms`);
      return 1;
    }
    if (response.status === 200 && body?.status === "ready" && body.database === "ok") {
      deps.log(`uptime ready ${elapsed()} ms`);
      return 0;
    }
    const reason = body?.database && body.database !== "ok" ? "database" : "not-ready";
    deps.log(`uptime not-ready reason=${reason} status=${response.status} ${elapsed()} ms`);
    return 1;
  } catch {
    deps.log(
      `uptime not-ready reason=${controller.signal.aborted ? "timeout" : "no-answer"} ${elapsed()} ms`,
    );
    return 1;
  } finally {
    clearTimeout(timer);
  }
}

await runAsCommand(import.meta, () => main(process.argv.slice(2)));
