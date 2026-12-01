import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  acquireLock,
  APP_DATA_FILES,
  assertLocalTarget,
  fileLock,
  LOCK_PATH,
  CONTAINER,
  defaultMovedClockDeps,
  FUTURE_SESSIONS_QUERY,
  LIBRARY_SHA256,
  LIBRARY_VARIABLE,
  listedTestFiles,
  type MovedClockDeps,
  parseOptions,
  readLibrary,
  redatingProbe,
  redatingScript,
  runMovedClock,
  targetInstant,
  testArguments,
  testEnvironment,
} from "./moved-clock.ts";
import { OFFSET_VARIABLE, shiftedDate } from "./moved-clock-preload.ts";

const NOW = Date.parse("2026-11-30T09:00:00Z");
const FILE = "tests/database/weekend-picks.test.ts";
const WORKER_RUN = ["2027-07-06", "--name-pattern", "in worker_3", FILE];

describe("moved clock: the date and the command line", () => {
  it("starts at 12:00 Budapest time, in summer and in winter time", () => {
    assert.equal(
      new Date(targetInstant("2027-07-06", NOW)).toISOString(),
      "2027-07-06T10:00:00.000Z",
    );
    assert.equal(
      new Date(targetInstant("2027-12-06", NOW)).toISOString(),
      "2027-12-06T11:00:00.000Z",
    );
  });

  it("refuses a date that does not exist, has another form, or is not after today", () => {
    for (const bad of ["2027-02-30", "2027-13-01", "06-07-2027", "2027-7-6", "tomorrow"]) {
      assert.throws(() => targetInstant(bad, NOW), /not a valid date/, bad);
    }
    for (const past of ["2026-11-30", "2025-07-06"]) {
      assert.throws(() => targetInstant(past, NOW), /after today/, past);
    }
    // 23:30 UTC on 30 November is already 1 December in Budapest.
    assert.throws(
      () => targetInstant("2026-12-01", Date.parse("2026-11-30T23:30:00Z")),
      /after today/,
    );
  });

  it("refuses a run that could empty the app data unless that is asked for", () => {
    assert.throws(() => parseOptions(["2027-07-06"]), /could empty the local app data/);
    assert.throws(() => parseOptions(["2027-07-06", FILE]), /could empty the local app data/);
    assert.equal(parseOptions(["2027-07-06", "--wipe-app-data"]).wipeAppData, true);
    assert.deepEqual(parseOptions(WORKER_RUN).files, [FILE]);
    for (const worker of [1, 2, 3, 4]) {
      parseOptions(["2027-07-06", "--name-pattern", `in worker_${worker}`, FILE]);
    }
  });

  it("does not take a name pattern as consent unless it is exactly a worker-copy group", () => {
    for (const pattern of ["in public", ".", "in worker_3|in public", "in worker_5", "worker_3"]) {
      assert.throws(
        () => parseOptions(["2027-07-06", "--name-pattern", pattern, FILE]),
        /not exactly "in worker_1" to "in worker_4"/,
        pattern,
      );
    }
  });

  it("refuses a worker pattern without named files, and with a file that works on the app data", () => {
    assert.throws(
      () => parseOptions(["2027-07-06", "--name-pattern", "in worker_3"]),
      /no test file is named/,
    );
    for (const name of ["seed", "reset"]) {
      assert.ok(APP_DATA_FILES.includes(`tests/database/${name}.test.ts`), name);
    }
    for (const file of APP_DATA_FILES) {
      assert.throws(
        () => parseOptions(["2027-07-06", "--name-pattern", "in worker_3", FILE, file]),
        /work on the app data/,
        file,
      );
      const agreed = ["2027-07-06", "--name-pattern", "in worker_3", file, "--wipe-app-data"];
      assert.equal(parseOptions(agreed).wipeAppData, true);
    }
  });

  it("lists every database test file that prepares the app data itself", () => {
    const folder = new URL("../../tests/database/", import.meta.url);
    const found = readdirSync(folder)
      .filter((name) => name.endsWith(".test.ts"))
      .filter((name) => {
        const text = readFileSync(new URL(name, folder), "utf8");
        return (
          /prepareSchema\(\w+, "public"\)|\.\.\.SCHEMAS, "public"\]\) await prepareSchema/.test(
            text,
          ) || /^const SCHEMA = "public";/m.test(text)
        );
      })
      .map((name) => `tests/database/${name}`);
    assert.ok(found.length >= 3, found.join(", "));
    for (const file of found) assert.ok(APP_DATA_FILES.includes(file), file);
    for (const file of APP_DATA_FILES)
      assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)));
  });

  it("refuses unknown arguments", () => {
    assert.throws(() => parseOptions([]), /Give the pretend date/);
    assert.throws(() => parseOptions(["2027-07-06", "--yes"]), /Unknown option/);
    assert.throws(() => parseOptions(["2027-07-06", "--name-pattern"]), /needs a value/);
    assert.throws(() => parseOptions(["2027-07-06", "../x.test.ts"]), /Not a database test file/);
    assert.throws(() => parseOptions(["--cleanup", "2027-07-06"]), /no other argument/);
    assert.equal(parseOptions(["--cleanup", "--override-lock"]).overrideLock, true);
  });

  it("builds the test command and the test environment", () => {
    assert.deepEqual(testArguments([FILE], "in worker_3"), [
      "--experimental-strip-types",
      "--test",
      "--test-concurrency=1",
      "--test-name-pattern=in worker_3",
      FILE,
    ]);
    assert.equal(testArguments([FILE]).length, 4);
    const environment = testEnvironment({ NODE_OPTIONS: "--no-warnings", KEEP: "1" }, 90);
    assert.equal(environment[OFFSET_VARIABLE], "90");
    assert.equal(environment.KEEP, "1");
    assert.match(
      environment.NODE_OPTIONS!,
      /^--no-warnings --experimental-strip-types --import=file:\/\/.*moved-clock-preload\.ts$/,
    );
  });

  it("takes each file of the test:database:* lists once, and no other script", () => {
    assert.deepEqual(
      listedTestFiles({
        "test:database:a": "node --test a.test.ts b.test.ts",
        "test:database:b": "node --test b.test.ts",
        "test:database:shuffled": "node shuffled.ts",
        "test:database:moved-clock": "node scripts/db/moved-clock.ts",
        "test:scripts": "node --test c.test.ts",
      }),
      ["a.test.ts", "b.test.ts"],
    );
  });

  it("moves only the current time of JavaScript dates", () => {
    const Shifted = shiftedDate(Date, 86_400_000);
    const ahead = () => Math.round((new Shifted().getTime() - Date.now()) / 86_400_000);
    assert.equal(ahead(), 1);
    assert.equal(Math.round((Shifted.now() - Date.now()) / 86_400_000), 1);
    assert.equal(new Shifted("2026-01-01T00:00:00Z").toISOString(), "2026-01-01T00:00:00.000Z");
    assert.equal(new Shifted(2026, 0, 1).getFullYear(), 2026);
    assert.equal(Shifted.UTC(2026, 0, 1), Date.UTC(2026, 0, 1));
    assert.ok(new Shifted() instanceof Date);
    assert.equal(Object.getPrototypeOf(new Shifted(0)), Date.prototype);
    assert.equal(typeof (Shifted as unknown as () => string)(), "string");
  });
});

interface Fake {
  deps: MovedClockDeps;
  docker: string[];
  queries: string[];
  log: string[];
  installed: () => boolean;
  redating: () => boolean;
  redatings: string[];
  testRuns: () => number;
  interrupt: () => void;
}

/** A stand-in for Docker, the database and the test process; the "container" keeps one flag. */
function fake(
  options: {
    testStatus?: number;
    leftover?: boolean;
    clockStuck?: boolean;
    failOn?: string;
    interruptDuringTests?: boolean;
    /** Something else removes the pretend clock while the tests run. */
    clockLostDuringTests?: boolean;
    /** What an existing lock file says. */
    lockedBy?: string;
    redatingBroken?: boolean;
    probeAnswer?: string;
  } = {},
): Fake {
  let installed = options.leftover ?? false;
  let redating = options.leftover ?? false;
  let offset = 0;
  let tests = 0;
  let interrupt = () => undefined as void;
  const docker: string[] = [];
  const queries: string[] = [];
  const log: string[] = [];
  const redatings: string[] = [];
  const library = Buffer.from("stand-in");
  const clock = () => new Date(NOW + (installed && !options.clockStuck ? offset : 0));
  const day = () => clock().toISOString().slice(0, 10);
  let held = options.lockedBy;
  const deps: MovedClockDeps = {
    lock: {
      path: "/stand-in/run.lock",
      create: (content) => {
        if (held !== undefined) return false;
        held = content;
        return true;
      },
      read: () => held,
      remove: () => {
        held = undefined;
      },
    },
    pid: 4242,
    docker: async (args, input) => {
      const line = args.join(" ");
      docker.push(line);
      const ok = (stdout = "") => ({ status: 0, stdout, stderr: "" });
      if (options.failOn && line.includes(options.failOn)) {
        return { status: 1, stdout: "", stderr: "boom" };
      }
      if (args[0] === "context") return ok("unix:///var/run/docker.sock\n");
      if (args[0] === "port") return ok("0.0.0.0:54322\n");
      if (line.includes("mkdir")) installed = true;
      if (line.includes(" rm -rf ")) installed = false;
      const sql = String(input ?? "");
      if (sql.includes("drop schema if exists moved_clock")) redating = false;
      if (sql.includes("create trigger moved_clock_redate")) {
        redating = !options.redatingBroken;
        redatings.push(sql);
      }
      if (sql.includes("set local role supabase_auth_admin")) {
        const real = redating ? 0 : -offset / 1000;
        return ok(`${options.probeAnswer ?? `${real}|${real}|-2678400|-2678400`}\n`);
      }
      if (line.includes("sh -s")) {
        offset = Number(args.at(-1)) * 1000;
        assert.match(String(input), /faketimerc/);
      }
      return ok(line.includes("if [ -e") && installed ? "/etc/faketimerc\n" : "");
    },
    connect: async () => ({
      query: async (sql: string) => {
        queries.push(sql);
        const one = (row: Record<string, unknown>) => ({ rows: [row], rowCount: 1 });
        if (sql === FUTURE_SESSIONS_QUERY) return { rows: [], rowCount: 2 };
        if (sql.startsWith("insert")) return one({ at: clock(), day: day() });
        if (sql.includes("::text") || sql.includes("current_date as")) return one({ value: day() });
        return one({ value: clock(), at: clock() });
      },
      end: async () => undefined,
    }),
    node: async (args, environment, run) => {
      if (args[0] === "-e") {
        const shifted = NOW + Number(environment[OFFSET_VARIABLE]) * 1000;
        return { status: 0, stdout: JSON.stringify([shifted, shifted]), stderr: "" };
      }
      tests++;
      if (options.clockLostDuringTests) installed = false;
      if (options.interruptDuringTests) {
        interrupt();
        assert.equal(run.signal.aborted, true);
      }
      return { status: options.testStatus ?? 0, stdout: "", stderr: "" };
    },
    onInterrupt: (handler) => {
      interrupt = handler;
      return () => undefined;
    },
    settings: () => ({
      databaseUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
      apiUrl: "http://127.0.0.1:54321",
      publicKey: "public",
    }),
    readFile: () => library,
    // The stand-in does not match until a test sets its checksum here.
    librarySha256: LIBRARY_SHA256,
    environment: {},
    platform: { arch: "arm64" },
    scripts: () => ({ "test:database:a": `node --test ${FILE}` }),
    now: () => NOW,
    sleep: async () => undefined,
    log: (line) => log.push(line),
  };
  return {
    deps,
    docker,
    queries,
    log,
    installed: () => installed,
    redating: () => redating,
    redatings,
    testRuns: () => tests,
    interrupt: () => interrupt(),
  };
}

const run = (world: Fake, argv: readonly string[] = WORKER_RUN) => runMovedClock(argv, world.deps);
const restarts = (world: Fake) => world.docker.filter((line) => line.startsWith("restart")).length;
const logged = (world: Fake, text: RegExp) => world.log.some((line) => text.test(line));

describe("moved clock: target and library", () => {
  const settings = () => fake().deps.settings();

  it("accepts the local test database", async () => {
    await assertLocalTarget(fake().deps, settings());
  });

  it("refuses another host, another password, a remote Docker and another port", async () => {
    const world = fake();
    for (const databaseUrl of [
      "postgresql://postgres:postgres@db.example.test:54322/postgres",
      "postgresql://postgres:other@127.0.0.1:54322/postgres",
      "postgresql://postgres:postgres@127.0.0.1:5432/postgres",
    ]) {
      await assert.rejects(assertLocalTarget(world.deps, { ...settings(), databaseUrl }));
    }
    const remote = { ...world.deps, environment: { DOCKER_HOST: "tcp://10.0.0.1:2375" } };
    await assert.rejects(assertLocalTarget(remote, settings()), /not on this machine/);
    assert.ok(world.docker.every((line) => /^(context|port) /.test(line)));
  });

  it("refuses a missing package and one with another checksum", () => {
    const { deps } = fake();
    const environment = { [LIBRARY_VARIABLE]: "/chosen.deb" };
    assert.throws(
      () => readLibrary({ ...deps, environment, readFile: () => undefined }),
      /was not found/,
    );
    assert.throws(() => readLibrary(deps), /expected SHA256/);
    const content = readLibrary({
      ...deps,
      librarySha256: createHash("sha256").update("stand-in").digest("hex"),
    });
    assert.equal(content.toString(), "stand-in");
    assert.equal(defaultMovedClockDeps().librarySha256, LIBRARY_SHA256);
  });
});

describe("moved clock: a run and its cleanup", () => {
  const ready = (options?: Parameters<typeof fake>[0]) => {
    const world = fake(options);
    world.deps.librarySha256 = createHash("sha256").update("stand-in").digest("hex");
    return world;
  };

  it("installs, checks each clock, runs the tests and removes the clock", async () => {
    const world = ready();
    assert.equal(await run(world), 0);
    assert.equal(world.testRuns(), 1);
    assert.equal(world.installed(), false);
    assert.equal(restarts(world), 2);
    // Nine clocks, before the tests and again after them.
    assert.equal(world.log.filter((line) => /^clock .* moved$/.test(line)).length, 18);
    assert.equal(world.deps.lock.read(), undefined, "the lock is released");
    assert.ok(world.queries.includes("rollback"));
    assert.ok(world.docker.includes(`restart --timeout 60 ${CONTAINER}`));
  });

  it("removes the clock after a failed test run and keeps the failure", async () => {
    const world = ready({ testStatus: 1 });
    assert.equal(await run(world), 1);
    assert.equal(world.installed(), false);
    assert.ok(logged(world, /MOVED CLOCK 2027-07-06 FAILED/));
  });

  it("removes the clock when the installation fails half way", async () => {
    const world = ready({ failOn: "sh -s" });
    assert.equal(await run(world), 1);
    assert.equal(world.testRuns(), 0);
    assert.equal(world.installed(), false);
  });

  it("runs no test when a clock still shows the real date", async () => {
    const world = ready({ clockStuck: true });
    assert.equal(await run(world), 1);
    assert.equal(world.testRuns(), 0);
    assert.equal(world.installed(), false);
    assert.ok(logged(world, /No test was run\. Still on another date: now\(\)/));
  });

  it("fails a run whose tests passed when the clock was no longer moved afterwards", async () => {
    const world = ready({ clockLostDuringTests: true });
    assert.equal(await run(world), 1);
    assert.equal(world.testRuns(), 1);
    assert.ok(logged(world, /This run proves nothing: after the tests .*now\(\)/));
    assert.ok(!logged(world, /passed/));
    assert.equal(world.installed(), false);
    assert.equal(world.redating(), false);
    assert.equal(world.deps.lock.read(), undefined);
  });

  it("checks the clocks after the tests and before the cleanup", async () => {
    const world = ready({ testStatus: 1 });
    assert.equal(await run(world), 1);
    const after = world.log.indexOf("checking the clocks again after the tests");
    const removal = world.log.indexOf("removing the pretend clock and restarting the database");
    assert.ok(after > 0 && removal > after);
    assert.equal(world.log.slice(after, removal).filter((line) => / moved$/.test(line)).length, 9);
  });

  it("refuses a second run and a cleanup while another is active, and changes nothing", async () => {
    for (const argv of [WORKER_RUN, ["--cleanup"]]) {
      const world = ready({ leftover: true, lockedBy: "process 17, started earlier" });
      assert.equal(await run(world, argv), 1);
      assert.ok(logged(world, /Another moved-clock run or cleanup is active \(process 17/));
      assert.ok(logged(world, /--cleanup --override-lock/));
      assert.equal(world.installed(), true, "the other run keeps its clock");
      assert.equal(world.redating(), true);
      assert.ok(world.docker.every((line) => /^(context|port) /.test(line)));
      assert.deepEqual(world.queries, []);
      assert.equal(world.deps.lock.read(), "process 17, started earlier");
    }
  });

  it("refuses a second start while the first run is in its tests", async () => {
    const world = ready();
    const first = world.deps.node;
    let second: number | undefined;
    world.deps.node = async (args, environment, options) => {
      if (args[0] !== "-e") second = await run(world, ["--cleanup"]);
      return first(args, environment, options);
    };
    assert.equal(await run(world), 0);
    assert.equal(second, 1);
    assert.equal(world.deps.lock.read(), undefined);
  });

  it("takes over the lock of a killed run only with --override-lock", async () => {
    const world = ready({ leftover: true, lockedBy: "process 17, started earlier" });
    assert.equal(await run(world, ["--cleanup", "--override-lock"]), 0);
    assert.ok(logged(world, /taking over the lock of: process 17/));
    assert.equal(world.installed(), false);
    assert.equal(world.redating(), false);
    assert.equal(world.deps.lock.read(), undefined);
    const again = ready({ lockedBy: "" });
    assert.equal(await run(again, [...WORKER_RUN, "--override-lock"]), 0);
    assert.equal(again.testRuns(), 1);
  });

  it("releases the lock after a failed or interrupted run, and never another run's lock", async () => {
    for (const options of [
      { testStatus: 1 },
      { interruptDuringTests: true },
      { failOn: "sh -s" },
    ]) {
      const world = ready(options);
      await run(world);
      assert.equal(world.deps.lock.read(), undefined);
    }
    const world = ready();
    const release = acquireLock(world.deps, false);
    world.deps.lock.remove();
    world.deps.lock.create("another run");
    release();
    assert.equal(world.deps.lock.read(), "another run");
  });

  it("keeps the lock in a file that only one run can create", () => {
    const folder = mkdtempSync(join(tmpdir(), "moved-clock-lock-"));
    try {
      const lock = fileLock(join(folder, "inner", "run.lock"));
      assert.equal(lock.read(), undefined);
      assert.equal(lock.create("first"), true);
      assert.equal(lock.create("second"), false);
      assert.equal(lock.read(), "first");
      lock.remove();
      lock.remove();
      assert.equal(lock.create("second"), true);
      assert.throws(() => fileLock(join(folder, "inner", "run.lock", "below")).create("x"));
      assert.equal(defaultMovedClockDeps().lock.path, LOCK_PATH);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("removes the clock after an interruption and says it was interrupted", async () => {
    const world = ready({ interruptDuringTests: true });
    assert.equal(await run(world), 130);
    assert.equal(world.installed(), false);
    assert.ok(logged(world, /interrupted/));
  });

  it("first clears what an earlier run left, also with --cleanup", async () => {
    const world = ready({ leftover: true });
    assert.equal(await run(world, ["--cleanup"]), 0);
    assert.equal(world.installed(), false);
    assert.equal(restarts(world), 1);
    assert.equal(world.testRuns(), 0);
    assert.ok(logged(world, /removed 2 future-dated test sessions/));
  });

  it("changes nothing for a refused command line, and prints help", async () => {
    const world = ready();
    assert.equal(await run(world, ["2027-07-06"]), 1);
    assert.equal(await run(world, ["--help"]), 0);
    assert.deepEqual(world.docker, []);
  });

  it("re-dates the sign-in records for the run only, and removes that again", async () => {
    const world = ready();
    assert.equal(await run(world), 0);
    assert.equal(world.redatings.length, 1);
    assert.equal(world.redating(), false);
    assert.ok(logged(world, /^sign-in records: re-dated/));
  });

  it("runs no test and does not pass when the sign-in records are not re-dated", async () => {
    const world = ready({ redatingBroken: true });
    assert.equal(await run(world), 1);
    assert.equal(world.testRuns(), 0);
    assert.equal(world.installed(), false);
    assert.ok(logged(world, /^sign-in records: NOT RE-DATED/));
    assert.ok(logged(world, /No test was run\. New sign-in records/));
    assert.ok(!logged(world, /passed/));
  });

  it("runs no test when an old session would be made new, or the probe says nothing", async () => {
    for (const probeAnswer of ["0|0|0|0", "0|0|-2678400", ""]) {
      const world = ready({ probeAnswer });
      assert.equal(await run(world), 1, probeAnswer);
      assert.equal(world.testRuns(), 0, probeAnswer);
      assert.equal(world.redating(), false, probeAnswer);
    }
  });

  it("removes the re-dating after a failed or interrupted run and with --cleanup", async () => {
    for (const options of [{ testStatus: 1 }, { interruptDuringTests: true }]) {
      const world = ready(options);
      await run(world);
      assert.equal(world.redating(), false);
    }
    const killed = ready({ leftover: true });
    assert.equal(await run(killed, ["--cleanup"]), 0);
    assert.equal(killed.redating(), false);
    assert.equal(killed.redatings.length, 0);
  });

  it("moves only what the sign-in service writes for a test account", () => {
    const script = redatingScript(90);
    assert.match(script, /current_user <> 'supabase_auth_admin'/);
    assert.match(script, /identity\.%@example\.test/);
    assert.match(script, /new\.created_at - real_now\)\) <= 300/);
    assert.match(script, /before insert or update on auth\.sessions/);
    assert.doesNotMatch(script, /30 days|current_session_is_active/);
    assert.match(redatingProbe(0), /rollback;\s*$/);
  });

  it("re-dates the public. test addresses only in a run that may change the app data", async () => {
    const appAddress = /u\.email like 'public\.%@example\.test'/;
    const worker = ready();
    assert.equal(await run(worker), 0);
    assert.doesNotMatch(worker.redatings[0]!, appAddress);
    assert.equal(worker.log.filter((line) => line.startsWith("sign-in records:")).length, 1);

    const full = ready();
    assert.equal(await run(full, ["2027-07-06", "--wipe-app-data"]), 0);
    assert.match(full.redatings[0]!, appAddress);
    assert.match(full.redatings[0]!, /worker_\[1-4\]/);
    assert.deepEqual(
      full.log
        .filter((line) => line.startsWith("sign-in records:"))
        .map((line) => line.split(", ")[1]),
      ["identity. address)", "public. address)"],
    );
    assert.match(redatingProbe(0, "public"), /'public\.moved-clock-probe@example\.test'/);
  });

  it("cleans up future-dated sessions of every kind of test address", () => {
    for (const pattern of [/identity\.%/, /worker_\[1-4\]/, /public\.%@example\.test/]) {
      assert.match(FUTURE_SESSIONS_QUERY, pattern);
    }
    assert.match(FUTURE_SESSIONS_QUERY, /s\.created_at > now\(\) \+ interval '1 hour'/);
  });

  it("refuses a machine the library is not built for before installing", async () => {
    const world = ready();
    world.deps.platform = { arch: "x64" };
    assert.equal(await run(world), 1);
    assert.equal(restarts(world), 0);
  });
});
