import { writeSync } from "node:fs";

/**
 * The command the owner starts: `npm run --silent migration:load -- --workbook <path> --mapping <path>`.
 *
 * A silent shell (NFR1.1). It imports only built-in modules. It first silences the console and the warnings and takes
 * every uncaught error, and only then loads the rest, so an error while a module loads, a library's warning or a
 * background error all end in one fixed line, a non-zero exit and nothing else.
 */
export const UNEXPECTED_LINE = "run failure: unexpected_error";

/** The parts of the process the shell takes over. */
export interface ShellHost {
  readonly console: object;
  readonly process: {
    on(event: "uncaughtException" | "unhandledRejection", listener: () => void): unknown;
    emitWarning: (...warning: never[]) => void;
    exit(code: number): unknown;
    exitCode?: unknown;
  };
  /** Writes one line at once, so that it is out before the process ends. */
  readonly write: (line: string) => void;
  readonly args: readonly string[];
}

export interface RunModule {
  runCommand(args: readonly string[], write: (line: string) => void): Promise<number>;
}

export async function startShell(load: () => Promise<RunModule>, host: ShellHost): Promise<void> {
  const silent = () => undefined;
  const methods = host.console as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(methods)) {
    if (typeof methods[name] === "function") methods[name] = silent;
  }
  host.process.emitWarning = silent;
  const fail = () => {
    host.write(UNEXPECTED_LINE);
    host.process.exit(1);
  };
  host.process.on("uncaughtException", fail);
  host.process.on("unhandledRejection", fail);
  try {
    const { runCommand } = await load();
    host.process.exitCode = await runCommand(host.args, host.write);
  } catch {
    fail();
  }
}

if (import.meta.main) {
  await startShell(() => import("./runner.ts"), {
    console,
    process: process as unknown as ShellHost["process"],
    write: (line) => writeSync(1, `${line}\n`),
    args: process.argv.slice(2),
  });
}
