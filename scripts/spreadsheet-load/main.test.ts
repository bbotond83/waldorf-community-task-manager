import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type RunModule, type ShellHost, startShell, UNEXPECTED_LINE } from "./main.ts";

const SECRET = "Kitalált Titok";
const folder = fileURLToPath(new URL(".", import.meta.url));

function fakeHost(args: readonly string[] = []) {
  const written: string[] = [];
  const logged: unknown[] = [];
  const exits: number[] = [];
  const listeners = new Map<string, () => void>();
  const fakeConsole = {
    log: (value: unknown) => logged.push(value),
    error: (value: unknown) => logged.push(value),
    warn: (value: unknown) => logged.push(value),
  };
  const host = {
    console: fakeConsole,
    process: {
      on: (event: string, listener: () => void) => listeners.set(event, listener),
      emitWarning: ((value: unknown) => logged.push(value)) as (...warning: never[]) => void,
      exit: (code: number) => exits.push(code),
      exitCode: undefined as unknown,
    },
    write: (line: string) => written.push(line),
    args,
  } satisfies ShellHost;
  return { host, fakeConsole, written, logged, exits, listeners };
}

const child = (script: string) =>
  spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script],
    { cwd: folder, encoding: "utf8" },
  );

describe("the silent shell", () => {
  it("passes the arguments on and ends with the run's own exit code", async () => {
    const { host, written, exits } = fakeHost(["--workbook", "a"]);
    const seen: (readonly string[])[] = [];
    await startShell(
      async () => ({
        runCommand: async (args, write) => {
          seen.push(args);
          write("a report line");
          return 0;
        },
      }),
      host,
    );
    assert.deepEqual(seen, [["--workbook", "a"]]);
    assert.deepEqual(written, ["a report line"]);
    assert.equal(host.process.exitCode, 0);
    assert.deepEqual(exits, []);
  });

  it("silences the console and the warnings before anything else is loaded", async () => {
    const { host, fakeConsole, logged } = fakeHost();
    await startShell(async () => {
      fakeConsole.log(SECRET);
      fakeConsole.error(SECRET);
      fakeConsole.warn(SECRET);
      (host.process.emitWarning as (value: string) => void)(SECRET);
      return { runCommand: async () => 0 };
    }, host);
    assert.deepEqual(logged, []);
  });

  it("answers one fixed line for an error while loading or running", async () => {
    const failing: (() => Promise<RunModule>)[] = [
      async () => {
        throw new Error(SECRET);
      },
      async () => ({
        runCommand: async () => {
          throw new Error(SECRET);
        },
      }),
    ];
    for (const load of failing) {
      const { host, written, exits } = fakeHost();
      await startShell(load, host);
      assert.deepEqual(written, [UNEXPECTED_LINE]);
      assert.deepEqual(exits, [1]);
    }
  });

  it("takes every uncaught error and unhandled rejection", async () => {
    const { host, written, exits, listeners } = fakeHost();
    await startShell(async () => ({ runCommand: async () => 0 }), host);
    for (const event of ["uncaughtException", "unhandledRejection"]) listeners.get(event)!();
    assert.deepEqual(written, [UNEXPECTED_LINE, UNEXPECTED_LINE]);
    assert.deepEqual(exits, [1, 1]);
  });

  it("prints nothing but the fixed line for a real background error in its own process", () => {
    for (const background of [
      `setTimeout(() => { throw new Error(${JSON.stringify(SECRET)}); }, 5)`,
      `Promise.reject(new Error(${JSON.stringify(SECRET)}))`,
    ]) {
      const result = child(
        [
          `import { writeSync } from "node:fs";`,
          `import { startShell } from "./main.ts";`,
          `await startShell(async () => ({ runCommand: () => {`,
          `  console.log(${JSON.stringify(SECRET)});`,
          `  process.emitWarning(${JSON.stringify(SECRET)});`,
          `  ${background};`,
          `  return new Promise((resolve) => setTimeout(() => resolve(0), 200));`,
          `} }), { console, process, write: (line) => writeSync(1, line + "\\n"), args: [] });`,
        ].join("\n"),
      );
      assert.equal(result.status, 1, background);
      assert.equal(result.stdout, `${UNEXPECTED_LINE}\n`);
      assert.equal(result.stderr, "");
    }
  });

  it("runs as the owner's command: a report on standard output, nothing else, and no path", () => {
    const result = spawnSync(
      process.execPath,
      [
        "--experimental-strip-types",
        "--no-warnings",
        "main.ts",
        "--workbook",
        `/nowhere/${SECRET}.xlsx`,
        "--mapping",
        `/nowhere/${SECRET}.json`,
      ],
      {
        cwd: folder,
        encoding: "utf8",
        // An invented fingerprint key (data safety U2), so the run gets as far as the files.
        env: { ...process.env, FAMILY_FINGERPRINT_KEY: "0123456789abcdef".repeat(4) },
      },
    );
    assert.equal(result.status, 1);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /^families: read 0.*\n.*\n.*\nrun failure: workbook_unreadable\n/);
    assert.equal(result.stdout.includes("nowhere"), false);
  });
});
