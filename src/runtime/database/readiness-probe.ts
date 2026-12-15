import { getDatabaseClient } from "./client.ts";
import { readDatabaseConfig } from "./config.ts";

/**
 * The database part of the readiness address (free hosting, NFR4.9, NFR6.3). It asks the named function
 * `platform_readiness()` (migration 20261088) whether the migrations reached the schema, and answers with one of
 * three words only: `ok`, `unavailable` or `timeout`. Server text never leaves this module.
 *
 * One answer is reused for 30 seconds per server instance, and at most one question is in flight, so an uptime
 * check or a burst of page loads never queues work in the free database. A question that takes longer than five
 * seconds is answered `timeout`; that answer is reused too, so a slow database is not asked again at once.
 */
export type ReadinessAnswer = "ok" | "unavailable" | "timeout";

export const READINESS_TIMEOUT_MS = 5_000;
export const READINESS_REUSE_MS = 30_000;

export interface ReadinessProbeDeps {
  /** Asks the database; resolves true only when the function answered true. Any error is caught by the probe. */
  ask: () => Promise<boolean>;
  now: () => number;
  setTimer: (callback: () => void, milliseconds: number) => unknown;
  clearTimer: (handle: unknown) => void;
  timeoutMs?: number;
  reuseMs?: number;
}

export interface ReadinessProbe {
  check(): Promise<ReadinessAnswer>;
}

export function createReadinessProbe(deps: ReadinessProbeDeps): ReadinessProbe {
  const timeoutMs = deps.timeoutMs ?? READINESS_TIMEOUT_MS;
  const reuseMs = deps.reuseMs ?? READINESS_REUSE_MS;
  let last: { answer: ReadinessAnswer; at: number } | undefined;
  let inFlight: Promise<ReadinessAnswer> | undefined;

  const askOnce = async (): Promise<ReadinessAnswer> => {
    let handle: unknown;
    const timeout = new Promise<ReadinessAnswer>((resolve) => {
      handle = deps.setTimer(() => resolve("timeout"), timeoutMs);
    });
    const asked = deps.ask().then(
      (ready): ReadinessAnswer => (ready ? "ok" : "unavailable"),
      (): ReadinessAnswer => "unavailable",
    );
    try {
      return await Promise.race([asked, timeout]);
    } finally {
      deps.clearTimer(handle);
    }
  };

  return {
    check() {
      if (last && deps.now() - last.at < reuseMs) return Promise.resolve(last.answer);
      if (inFlight) return inFlight;
      inFlight = askOnce().then((answer) => {
        last = { answer, at: deps.now() };
        inFlight = undefined;
        return answer;
      });
      return inFlight;
    },
  };
}

const READINESS_RETRY = { idempotencyKey: "readiness", action: "readiness" } as const;

let shared: ReadinessProbe | undefined;

/**
 * The probe of this server instance, asking through the application's one database client. Without a valid
 * database configuration the answer is `unavailable`; the readiness route checks the configuration first anyway.
 */
export function getReadinessProbe(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ReadinessProbe {
  if (shared) return shared;
  shared = createReadinessProbe({
    ask: async () => {
      const config = readDatabaseConfig(environment);
      if (!config.ok) return false;
      const result = await getDatabaseClient(config.value).read<boolean>(
        (client) => client.rpc("platform_readiness"),
        READINESS_RETRY,
      );
      return result.state === "success" && result.data === true;
    },
    now: () => Date.now(),
    setTimer: (callback, milliseconds) => setTimeout(callback, milliseconds),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  });
  return shared;
}

export function resetReadinessProbeForTests(): void {
  shared = undefined;
}
