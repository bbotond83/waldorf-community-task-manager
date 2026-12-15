import { appendFileSync } from "node:fs";
import { parseArguments, runAsCommand, type Log } from "../db/common.ts";

/**
 * The Budapest time gate of the timed runs (free hosting, FR3.1, FR3.5, NFR4.2; cicd-pipeline.md "Timed-run
 * schedules"). GitHub schedules are in UTC and know nothing of summer time, so each timed workflow has two cron lines,
 * one for winter (Budapest = UTC+1) and one for summer (UTC+2). Both lines fire all year; this gate lets a run go on
 * only when the line that fired matches the current Budapest offset, so the daily run starts at 07:00 and the Friday
 * run at 12:00 Budapest time, once. `friday_noon` also needs the Budapest weekday to be Friday. `deliver` has no gate.
 * A run started by hand (`--line manual`) always goes on.
 *
 * It prints the decision and the actual Budapest start time, and writes `run=true|false` to the step outputs.
 */
export const TIME_ZONE = "Europe/Budapest";
const MODES = ["daily", "friday_noon", "deliver"] as const;
const LINES = ["winter", "summer", "manual"] as const;
export type Mode = (typeof MODES)[number];
export type Line = (typeof LINES)[number];

/** The Budapest wall clock for an instant: offset from UTC in hours, weekday and time of day. */
export function budapestClock(at: Date): { offsetHours: number; weekday: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "long",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  ) as Record<string, string>;
  const wall = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  const offsetHours = Math.round((wall - Math.floor(at.getTime() / 1000) * 1000) / 3_600_000);
  return { offsetHours, weekday: parts.weekday!, time: `${parts.hour}:${parts.minute}` };
}

export type GateDecision = { run: boolean; reason: string; budapestTime: string };

export function decideTimeGate(mode: Mode, line: Line, at: Date): GateDecision {
  const clock = budapestClock(at);
  const budapestTime = `${clock.weekday} ${clock.time}`;
  if (mode === "deliver") return { run: true, reason: "deliver has no time gate", budapestTime };
  if (line === "manual") return { run: true, reason: "started by hand", budapestTime };
  const expected = line === "winter" ? 1 : 2;
  if (clock.offsetHours !== expected) {
    return {
      run: false,
      reason: `the ${line} line fired while Budapest is at UTC+${clock.offsetHours}`,
      budapestTime,
    };
  }
  if (mode === "friday_noon" && clock.weekday !== "Friday") {
    return { run: false, reason: "it is not Friday in Budapest", budapestTime };
  }
  return { run: true, reason: `the ${line} line matches Budapest time`, budapestTime };
}

export interface TimeGateDeps {
  now: () => Date;
  setOutput: (name: string, value: string) => void;
  log: Log;
}

export function defaultTimeGateDeps(): TimeGateDeps {
  return {
    now: () => new Date(),
    setOutput: (name, value) => {
      if (process.env.GITHUB_OUTPUT)
        appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
    },
    log: (line) => console.log(line),
  };
}

export async function main(
  argv: readonly string[],
  deps: TimeGateDeps = defaultTimeGateDeps(),
): Promise<number> {
  const { flags } = parseArguments(argv);
  const mode = flags.get("mode");
  const line = flags.get("line");
  if (typeof mode !== "string" || !(MODES as readonly string[]).includes(mode)) {
    deps.log("time_gate_failed setting=mode");
    return 1;
  }
  if (typeof line !== "string" || !(LINES as readonly string[]).includes(line)) {
    deps.log("time_gate_failed setting=line");
    return 1;
  }
  const decision = decideTimeGate(mode as Mode, line as Line, deps.now());
  deps.setOutput("run", decision.run ? "true" : "false");
  deps.log(
    `time_gate mode=${mode} line=${line} result=${decision.run ? "run" : "skip"} budapest_start="${decision.budapestTime}" reason="${decision.reason}"`,
  );
  return 0;
}

await runAsCommand(import.meta, () => main(process.argv.slice(2)));
