import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  describeFailure,
  loadToolingSettings,
  type Log,
  runAsCommand,
  type SqlClient,
  ToolingError,
  type ToolingSettings,
} from "./common.ts";
import { assertLocalSettings, connectLocalStack } from "./local-guard.ts";
import { OFFSET_VARIABLE } from "./moved-clock-preload.ts";
import { connectPostgres } from "./postgres.ts";
import { PROJECT_ID, PUBLISHED_PORTS, type RunResult } from "./stack.ts";

/**
 * Runs database tests as if today were a later date, to find tests that stop working on their own.
 * It preloads libfaketime into the local stack's database container (every SQL clock moves) and shifts
 * the JavaScript date of the test processes by the same amount. The sign-in service keeps the real clock,
 * so the session times it writes for test accounts are moved by the same amount. The Mac's and Docker's
 * clocks are not touched. The pretend clock is two settings files and one folder inside the container and
 * one database trigger, all removed after every run; the command never downloads anything.
 */
export const HELP = `Usage: npm run test:database:moved-clock -- <YYYY-MM-DD> [options] [test files...]
       npm run test:database:moved-clock -- --cleanup [--override-lock]

  <YYYY-MM-DD>           the pretend date (after today); the clock starts at 12:00 Budapest time
  test files             a subset such as tests/database/weekend-picks.test.ts; none means every
                         file of the test:database:* lists
  --name-pattern <text>  only matching test groups, for example "in worker_3" (worker copy)
  --wipe-app-data        accepts that the run may empty or change the local app data. It is required
                         unless the pattern is exactly "in worker_1" to "in worker_4" AND test files
                         are named, none of them seed, reset, identity-config, identity-email-change
                         or identity-password-rule (these work on the app data)
  --cleanup              only remove a pretend clock left by a killed run
  --override-lock        only after a run was killed: take over the lock it left behind. Never use
                         it while another run is still going

One run or cleanup at a time. Needs the running local stack, and the library package in
~/.cache/waldorf-moved-clock/ or named by MOVED_CLOCK_LIBFAKETIME_DEB (see the README). Even a
worker-copy run can leave rows dated in the future in public.sign_in_attempts (see the README).`;

export const CONTAINER = `supabase_db_${PROJECT_ID}`;
export const LIBRARY_FILE = "libfaketime_0.9.10-2.1_arm64.deb";
export const LIBRARY_SHA256 = "2e09e24e85c77bdc555a04b4a6dd4523092066135d08ef233396e8f984a3daf2";
export const LIBRARY_VARIABLE = "MOVED_CLOCK_LIBFAKETIME_DEB";

const FOLDER = "/var/tmp/moved-clock";
const PRELOAD_FILE = "/etc/ld-nix.so.preload";
const TIME_FILE = "/etc/faketimerc";
const LIBRARY_PATH = `${FOLDER}/usr/lib/aarch64-linux-gnu/faketime/libfaketime.so.1`;
const TOLERANCE_SECONDS = 5 * 60;
const TOLERANCE_MS = TOLERANCE_SECONDS * 1000;
const RESTART_SECONDS = 60;
const READY_TRIES = 90;

/** Unpacks the package inside the container (the image has no `ar`) and writes the two settings files. */
export const INSTALL_SCRIPT = `set -e
cd ${FOLDER}
total=$(stat -c %s lib.deb)
at=8
while [ "$at" -lt "$total" ]; do
  header=$(dd if=lib.deb bs=1 skip="$at" count=60 2>/dev/null)
  name=$(printf '%s' "$header" | cut -c1-16 | tr -d ' /')
  size=$(printf '%s' "$header" | cut -c49-58 | tr -d ' ')
  tail -c +"$((at + 61))" lib.deb | head -c "$size" >"$name"
  at=$((at + 60 + size + size % 2))
done
tar -xf data.tar.xz
chmod -R a+rX ${FOLDER}
test -f ${LIBRARY_PATH}
printf '+%s\\n' "$1" >${TIME_FILE}
echo ${LIBRARY_PATH} >${PRELOAD_FILE}
`;

/**
 * The accounts the tests create: the identity tests' own addresses and the worker copies' addresses. The test groups
 * that run "in public" use addresses that start with `public.`, as the app's own seeded accounts do, so those count only
 * in a run that is allowed to change the app data (`--wipe-app-data`).
 */
const testAccount = (withAppSchema: boolean) =>
  `(u.email like 'identity.%@example.test' or u.email ~ '^worker_[1-4]\\.'${
    withAppSchema ? " or u.email like 'public.%@example.test'" : ""
  })`;

/**
 * Sessions the tests made under the pretend date would never age out; only test accounts are touched. The cleanup does
 * not know how a killed run was started, so it covers the `public.` test addresses too; it only ever removes a session
 * dated in the future.
 */
export const FUTURE_SESSIONS_QUERY = `delete from auth.sessions s using auth.users u
 where u.id = s.user_id and s.created_at > now() + interval '1 hour'
   and ${testAccount(true)}`;

/**
 * The sign-in service's clock stays real, so under a pretend date more than 30 days ahead the database would treat each
 * of its new sessions as too old. For the length of a run, this trigger moves the times that service writes for a test
 * account by the same amount as the clock. It touches only a time that the sign-in service itself writes and that shows
 * the real time; times that tests write, including deliberately old ones, stay as written. The app's rules and the
 * 30-day limit are not changed.
 */
export const redatingScript = (
  offsetSeconds: number,
  withAppSchema = false,
) => `create schema moved_clock;
create function moved_clock.redate_session() returns trigger language plpgsql as $redate$
declare
  shift constant interval := make_interval(secs => ${offsetSeconds});
  real_now constant timestamptz := clock_timestamp() - make_interval(secs => ${offsetSeconds});
begin
  if current_user <> 'supabase_auth_admin' or not exists (
       select 1 from auth.users u where u.id = new.user_id and ${testAccount(withAppSchema)}) then
    return new;
  end if;
  if abs(extract(epoch from new.created_at - real_now)) <= ${TOLERANCE_SECONDS} then
    new.created_at := new.created_at + shift;
  end if;
  if abs(extract(epoch from (new.refreshed_at at time zone 'UTC') - real_now)) <= ${TOLERANCE_SECONDS} then
    new.refreshed_at := new.refreshed_at + shift;
  end if;
  return new;
end $redate$;
create trigger moved_clock_redate before insert or update on auth.sessions
  for each row execute function moved_clock.redate_session();
`;

/** Removes the trigger with its function; safe to repeat. */
export const DROP_REDATING = "drop schema if exists moved_clock cascade";

const DAYS_31 = 31 * 86_400;

/**
 * Writes two sessions as the sign-in service would, in a transaction that is rolled back: one stamped with the real
 * time, which must come out on the pretend time, and one that is 31 days old, which must stay that old. It answers how
 * far each stored time is from the database's now, in seconds.
 */
export const redatingProbe = (realNowMs: number, prefix: "identity" | "public" = "identity") => {
  const user = "00000000-0000-4000-8000-00000000c10c";
  const real = `to_timestamp(${Math.floor(realNowMs / 1000)})`;
  const old = `clock_timestamp() - make_interval(secs => ${DAYS_31})`;
  return `begin;
insert into auth.users (id, email) values ('${user}', '${prefix}.moved-clock-probe@example.test');
set local role supabase_auth_admin;
create temporary table redating_probe (kind text, created timestamptz, refreshed timestamp) on commit drop;
with fresh as (
  insert into auth.sessions (id, user_id, created_at, refreshed_at)
  values (gen_random_uuid(), '${user}', ${real}, ${real} at time zone 'UTC') returning created_at, refreshed_at)
insert into redating_probe select 'fresh', created_at, refreshed_at from fresh;
with aged as (
  insert into auth.sessions (id, user_id, created_at, refreshed_at)
  values (gen_random_uuid(), '${user}', ${old}, (${old}) at time zone 'UTC') returning created_at, refreshed_at)
insert into redating_probe select 'aged', created_at, refreshed_at from aged;
select concat_ws('|',
  max(round(extract(epoch from created - clock_timestamp()))) filter (where kind = 'fresh'),
  max(round(extract(epoch from (refreshed at time zone 'UTC') - clock_timestamp()))) filter (where kind = 'fresh'),
  max(round(extract(epoch from created - clock_timestamp()))) filter (where kind = 'aged'),
  max(round(extract(epoch from (refreshed at time zone 'UTC') - clock_timestamp()))) filter (where kind = 'aged'))
from redating_probe;
rollback;
`;
};

/**
 * Test files that work on the app data (`public`) or on its sign-in records outside the "in public" groups. They always
 * need `--wipe-app-data`, whatever the name pattern.
 */
export const APP_DATA_FILES: readonly string[] = [
  "seed",
  "reset",
  "identity-config",
  "identity-email-change",
  "identity-password-rule",
].map((name) => `tests/database/${name}.test.ts`);

const WORKER_COPY_PATTERN = /^in worker_[1-4]$/;

export interface Options {
  cleanupOnly: boolean;
  date: string;
  files: string[];
  namePattern?: string;
  wipeAppData: boolean;
  overrideLock: boolean;
}

const refuse = (message: string) => new ToolingError("arguments", message);

export function parseOptions(argv: readonly string[]): Options {
  const options: Options = {
    cleanupOnly: false,
    date: "",
    files: [],
    wipeAppData: false,
    overrideLock: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]!;
    if (argument === "--cleanup") options.cleanupOnly = true;
    else if (argument === "--override-lock") options.overrideLock = true;
    else if (argument === "--wipe-app-data") options.wipeAppData = true;
    else if (argument === "--name-pattern") {
      const value = argv[++index];
      if (!value || value.startsWith("--")) throw refuse("--name-pattern needs a value.");
      options.namePattern = value;
    } else if (argument.startsWith("--")) throw refuse(`Unknown option ${argument}.`);
    else if (!options.date) options.date = argument;
    else if (/^tests\/database\/[a-z0-9-]+\.test\.ts$/.test(argument)) options.files.push(argument);
    else throw refuse(`Not a database test file: ${argument}.`);
  }
  if (options.cleanupOnly) {
    if (argv.some((argument) => argument !== "--cleanup" && argument !== "--override-lock")) {
      throw refuse("--cleanup takes no other argument than --override-lock.");
    }
    return options;
  }
  if (!options.date) throw refuse("Give the pretend date as YYYY-MM-DD.");
  if (!options.wipeAppData) assertWorkerCopyOnly(options);
  return options;
}

/** Without `--wipe-app-data`, only a run that is known to stay on a worker copy is allowed. */
function assertWorkerCopyOnly({ namePattern, files }: Options): void {
  const unsafe = files.filter((file) => APP_DATA_FILES.includes(file));
  const reason = !WORKER_COPY_PATTERN.test(namePattern ?? "")
    ? 'the name pattern is not exactly "in worker_1" to "in worker_4"'
    : files.length === 0
      ? "no test file is named, so every listed file would run"
      : unsafe.length > 0
        ? `these files work on the app data: ${unsafe.join(", ")}`
        : undefined;
  if (reason) {
    throw refuse(
      `This run could empty the local app data: ${reason}. Name safe files with --name-pattern "in worker_3", or add --wipe-app-data to accept the loss.`,
    );
  }
}

function budapestParts(instant: number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: string) => parts.find((entry) => entry.type === type)!.value;
  return { day: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) };
}

/** 12:00 in Budapest on the pretend date, so a run is far from midnight. Refuses a bad or past date. */
export function targetInstant(date: string, now: number): number {
  const noonUtc = Date.parse(`${date}T12:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(noonUtc) ||
    new Date(noonUtc).toISOString().slice(0, 10) !== date
  ) {
    throw refuse(`"${date}" is not a valid date; use YYYY-MM-DD.`);
  }
  if (date <= budapestParts(now).day) throw refuse(`The pretend date must be after today.`);
  return noonUtc - (budapestParts(noonUtc).hour - 12) * 3_600_000;
}

/** Every file named by a `test:database:*` script that runs the Node test runner, once. */
export function listedTestFiles(scripts: Readonly<Record<string, string>>): string[] {
  const files = Object.entries(scripts)
    .filter(([name, command]) => name.startsWith("test:database:") && command.includes(" --test "))
    .flatMap(([, command]) => command.split(/\s+/).filter((word) => word.endsWith(".test.ts")));
  return [...new Set(files)];
}

export function testArguments(files: readonly string[], namePattern?: string): string[] {
  return [
    "--experimental-strip-types",
    "--test",
    "--test-concurrency=1",
    ...(namePattern ? [`--test-name-pattern=${namePattern}`] : []),
    ...files,
  ];
}

export function testEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  offsetSeconds: number,
): Record<string, string | undefined> {
  const preload = pathToFileURL(fileURLToPath(new URL("moved-clock-preload.ts", import.meta.url)));
  return {
    ...environment,
    [OFFSET_VARIABLE]: String(offsetSeconds),
    NODE_OPTIONS: [environment.NODE_OPTIONS, `--experimental-strip-types --import=${preload.href}`]
      .filter(Boolean)
      .join(" "),
  };
}

/** A file that marks a run or cleanup as active; it lives outside the repository, shared by all checkouts. */
export interface RunLock {
  path: string;
  /** Creates the file in one step; false when it already exists. */
  create: (content: string) => boolean;
  read: () => string | undefined;
  remove: () => void;
}

export interface MovedClockDeps {
  lock: RunLock;
  pid: number;
  /** Runs `docker` apart from the terminal's process group, so Ctrl-C cannot cut a cleanup short. */
  docker: (args: readonly string[], input?: Buffer | string) => Promise<RunResult>;
  connect: (settings: ToolingSettings) => Promise<SqlClient>;
  /** Runs `node` with the test arguments and returns its exit code. */
  node: (
    args: readonly string[],
    environment: Record<string, string | undefined>,
    options: { capture: boolean; signal: AbortSignal },
  ) => Promise<RunResult>;
  onInterrupt: (handler: () => void) => () => void;
  settings: () => ToolingSettings;
  readFile: (path: string) => Buffer | undefined;
  librarySha256: string;
  environment: Readonly<Record<string, string | undefined>>;
  platform: { arch: string };
  scripts: () => Record<string, string>;
  now: () => number;
  sleep: (milliseconds: number) => Promise<void>;
  log: Log;
}

async function docker(deps: MovedClockDeps, args: readonly string[], input?: Buffer | string) {
  const result = await deps.docker(args, input);
  if (result.status !== 0) {
    throw new ToolingError("docker", `docker ${args[0]} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

/** Only this machine's Docker, and only the container that serves the test database's port. */
export async function assertLocalTarget(
  deps: MovedClockDeps,
  settings: ToolingSettings,
): Promise<void> {
  assertLocalSettings(settings);
  const endpoint =
    deps.environment.DOCKER_HOST ||
    (await docker(deps, ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"])).trim();
  if (!endpoint.startsWith("unix://")) {
    throw new ToolingError("target", "Docker is not on this machine; nothing was changed.");
  }
  const port = Number(new URL(settings.databaseUrl).port);
  const published = await docker(deps, ["port", CONTAINER, "5432/tcp"]);
  if (port !== PUBLISHED_PORTS.database || !published.includes(`:${port}`)) {
    throw new ToolingError(
      "target",
      "DATABASE_URL is not the local test database of this project; nothing was changed.",
    );
  }
}

async function restartDatabase(deps: MovedClockDeps): Promise<void> {
  // A long timeout: with Docker's 10 seconds the database can be killed and has to recover.
  await docker(deps, ["restart", "--timeout", String(RESTART_SECONDS), CONTAINER]);
  for (let attempt = 0; attempt < READY_TRIES; attempt++) {
    const ready = await deps.docker(["exec", CONTAINER, "pg_isready", "-q", "-h", "127.0.0.1"]);
    if (ready.status === 0) return;
    await deps.sleep(1000);
  }
  throw new ToolingError("restart", "The database did not become ready again.");
}

async function withDatabase<T>(
  deps: MovedClockDeps,
  settings: ToolingSettings,
  work: (client: SqlClient) => Promise<T>,
): Promise<T> {
  const client = await deps.connect(settings);
  try {
    return await work(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** Runs SQL inside the container as the database's administrator, and answers what it printed. */
const adminSql = (deps: MovedClockDeps, script: string, flags: readonly string[] = []) =>
  docker(
    deps,
    // prettier-ignore
    ["exec", "-i", CONTAINER, "psql", "-U", "supabase_admin", "-d", "postgres",
      "-v", "ON_ERROR_STOP=1", "-q", "-A", "-t", ...flags],
    script,
  );

/** Removes the pretend clock if there is any (safe to repeat), the re-dating, and the sessions left behind. */
export async function removePretendClock(
  deps: MovedClockDeps,
  settings: ToolingSettings,
): Promise<void> {
  const found = await docker(deps, [
    "exec",
    CONTAINER,
    "sh",
    "-c",
    `for p in ${PRELOAD_FILE} ${TIME_FILE} ${FOLDER}; do if [ -e "$p" ]; then echo "$p"; fi; done`,
  ]);
  if (found.trim()) {
    deps.log("removing the pretend clock and restarting the database");
    await docker(deps, ["exec", CONTAINER, "rm", "-rf", PRELOAD_FILE, TIME_FILE, FOLDER]);
    await restartDatabase(deps);
  }
  await adminSql(deps, `${DROP_REDATING};\n`);
  await withDatabase(deps, settings, async (client) => {
    const row = (await client.query("select clock_timestamp() as at")).rows[0]!;
    if (Math.abs(new Date(row.at as string).getTime() - deps.now()) > TOLERANCE_MS) {
      throw new ToolingError("cleanup", "The database clock still does not show the real time.");
    }
    const removed = await client.query(FUTURE_SESSIONS_QUERY);
    if (removed.rowCount) deps.log(`removed ${removed.rowCount} future-dated test sessions`);
  });
}

export function readLibrary(deps: MovedClockDeps): Buffer {
  const path =
    deps.environment[LIBRARY_VARIABLE] ||
    join(homedir(), ".cache", "waldorf-moved-clock", LIBRARY_FILE);
  const content = deps.readFile(path);
  if (!content) {
    throw new ToolingError(
      "library",
      `${LIBRARY_FILE} was not found. Put it in ~/.cache/waldorf-moved-clock/ or set ${LIBRARY_VARIABLE} (see the README).`,
    );
  }
  if (createHash("sha256").update(content).digest("hex") !== deps.librarySha256) {
    throw new ToolingError("library", `${LIBRARY_FILE} does not have the expected SHA256.`);
  }
  return content;
}

async function installPretendClock(
  deps: MovedClockDeps,
  library: Buffer,
  offsetSeconds: number,
): Promise<void> {
  // Written to disk first, so the restart has little to do.
  const asAdmin = ["psql", "-U", "supabase_admin", "-d", "postgres", "-c", "checkpoint"];
  await docker(deps, ["exec", CONTAINER, ...asAdmin]);
  await docker(deps, ["exec", CONTAINER, "mkdir", FOLDER]);
  await docker(deps, ["exec", "-i", CONTAINER, "sh", "-c", `cat >${FOLDER}/lib.deb`], library);
  await docker(
    deps,
    ["exec", "-i", CONTAINER, "sh", "-s", "--", String(offsetSeconds)],
    INSTALL_SCRIPT,
  );
  await restartDatabase(deps);
}

const CLOCK_QUERIES = [
  ["now()", "select now() as value"],
  ["current_timestamp", "select current_timestamp as value"],
  ["current_date", "select current_date::text as value"],
  ["clock_timestamp()", "select clock_timestamp() as value"],
  ["school_today()", "select public.school_today()::text as value"],
] as const;

const JAVASCRIPT_PROBE = "console.log(JSON.stringify([Date.now(), new Date().getTime()]))";

/**
 * Takes the lock, or refuses. A second copy would remove the first one's pretend clock, so a lock that exists is never
 * taken over unless the person says so. Answers the function that releases this run's own lock.
 */
export function acquireLock(deps: MovedClockDeps, override: boolean): () => void {
  const mine = `process ${deps.pid}, started ${new Date(deps.now()).toISOString()}`;
  if (!deps.lock.create(mine)) {
    const holder = deps.lock.read()?.trim() || "unknown";
    if (!override) {
      throw new ToolingError(
        "lock",
        `Another moved-clock run or cleanup is active (${holder}; lock file ${deps.lock.path}). Nothing was changed. ` +
          "Wait for it to finish. Only if that process was killed, run " +
          "`npm run test:database:moved-clock -- --cleanup --override-lock`.",
      );
    }
    deps.log(`taking over the lock of: ${holder}`);
    deps.lock.remove();
    if (!deps.lock.create(mine)) {
      throw new ToolingError("lock", "Another run took the lock just now. Nothing was changed.");
    }
  }
  return () => {
    if (deps.lock.read() === mine) deps.lock.remove();
  };
}

/** Checks every required clock on its own and fails, with `failure`, when any shows another date. */
export async function checkClocks(
  deps: MovedClockDeps,
  settings: ToolingSettings,
  expected: () => number,
  environment: Record<string, string | undefined>,
  signal: AbortSignal,
  failure = "No test was run. Still on another date",
): Promise<void> {
  const wrong: string[] = [];
  const judge = (clock: string, value: unknown) => {
    const shown = value instanceof Date ? value.getTime() : value;
    const moved =
      typeof shown === "number"
        ? Math.abs(shown - expected()) <= TOLERANCE_MS
        : shown === budapestParts(expected()).day;
    deps.log(
      `clock ${clock}: ${typeof shown === "number" ? new Date(shown).toISOString() : String(shown)} ${moved ? "moved" : "NOT MOVED"}`,
    );
    if (!moved) wrong.push(clock);
  };
  await withDatabase(deps, settings, async (client) => {
    for (const [clock, query] of CLOCK_QUERIES) {
      judge(clock, (await client.query(query)).rows[0]?.value);
    }
    // A temporary table inside a rolled-back transaction: nothing of it stays.
    await client.query("begin");
    try {
      await client.query(
        "create temporary table moved_clock_probe (at timestamptz default now(), day date default current_date)",
      );
      const row = (
        await client.query(
          "insert into moved_clock_probe default values returning at, day::text as day",
        )
      ).rows[0]!;
      judge("column default now()", row.at);
      judge("column default current_date", row.day);
    } finally {
      await client.query("rollback");
    }
  });
  const probe = await deps.node(["-e", JAVASCRIPT_PROBE], environment, { capture: true, signal });
  const [fromNow, fromDate] =
    probe.status === 0 ? (JSON.parse(probe.stdout) as number[]) : [undefined, undefined];
  judge("JavaScript Date.now()", fromNow);
  judge("JavaScript new Date()", fromDate);
  if (wrong.length > 0) {
    throw new ToolingError("clocks", `${failure}: ${wrong.join(", ")}.`);
  }
}

/** Installs the re-dating and proves it, so that a run without it can never reach the tests or end as passed. */
export async function installRedating(
  deps: MovedClockDeps,
  offsetSeconds: number,
  withAppSchema = false,
): Promise<void> {
  await adminSql(deps, redatingScript(offsetSeconds, withAppSchema), ["--single-transaction"]);
  // One probe for each kind of address the run's tests sign in with.
  const kinds = withAppSchema ? (["identity", "public"] as const) : (["identity"] as const);
  for (const kind of kinds) {
    const answer = (await adminSql(deps, redatingProbe(deps.now(), kind))).trim();
    const distances = answer.split("|").map(Number);
    const expected = [0, 0, -DAYS_31, -DAYS_31];
    const right =
      distances.length === expected.length &&
      expected.every((value, at) => Math.abs(distances[at]! - value) <= TOLERANCE_SECONDS);
    deps.log(
      `sign-in records: ${right ? "re-dated" : "NOT RE-DATED"} (probe ${answer}, ${kind}. address)`,
    );
    if (!right) {
      throw new ToolingError(
        "sign-in",
        "No test was run. New sign-in records are not re-dated as expected.",
      );
    }
  }
}

export async function runMovedClock(
  argv: readonly string[],
  deps: MovedClockDeps,
): Promise<number> {
  if (argv.includes("--help")) {
    deps.log(HELP);
    return 0;
  }
  const interrupt = new AbortController();
  const stopListening = deps.onInterrupt(() => {
    deps.log("interrupted: removing the pretend clock, please wait");
    interrupt.abort();
  });
  const stopIfInterrupted = () => {
    if (interrupt.signal.aborted) throw new ToolingError("interrupted", "The run was interrupted.");
  };
  let releaseLock: (() => void) | undefined;
  try {
    const options = parseOptions(argv);
    const started = deps.now();
    const offsetSeconds = options.cleanupOnly
      ? 0
      : Math.round((targetInstant(options.date, started) - started) / 1000);
    const settings = deps.settings();
    await assertLocalTarget(deps, settings);
    releaseLock = acquireLock(deps, options.overrideLock);
    // First clear what a killed run may have left, then confirm the database is the local stack.
    await removePretendClock(deps, settings);
    if (options.cleanupOnly) {
      deps.log("MOVED CLOCK cleanup done: the database shows the real time");
      return 0;
    }
    const library = readLibrary(deps);
    if (deps.platform.arch !== "arm64") {
      throw new ToolingError("library", "The pinned library package is for arm64 machines only.");
    }
    const files = options.files.length > 0 ? options.files : listedTestFiles(deps.scripts());
    stopIfInterrupted();
    const environment = testEnvironment(deps.environment, offsetSeconds);
    let status = 1;
    try {
      await installPretendClock(deps, library, offsetSeconds);
      stopIfInterrupted();
      const pretendNow = () => deps.now() + offsetSeconds * 1000;
      await checkClocks(deps, settings, pretendNow, environment, interrupt.signal);
      stopIfInterrupted();
      await installRedating(deps, offsetSeconds, options.wipeAppData);
      stopIfInterrupted();
      deps.log(`running ${files.length} test files with the pretend date ${options.date}`);
      const tests = await deps.node(testArguments(files, options.namePattern), environment, {
        capture: false,
        signal: interrupt.signal,
      });
      stopIfInterrupted();
      // Before the cleanup: results count only if the clocks were still moved when the tests ended.
      deps.log("checking the clocks again after the tests");
      await checkClocks(
        deps,
        settings,
        pretendNow,
        environment,
        interrupt.signal,
        "This run proves nothing: after the tests these clocks no longer showed the pretend date",
      );
      stopIfInterrupted();
      status = tests.status ?? 1;
    } finally {
      await removePretendClock(deps, settings);
      deps.log("pretend clock removed: the database shows the real time");
    }
    deps.log(
      `MOVED CLOCK ${options.date} ${status === 0 ? "passed" : "FAILED"} (${files.length} files)`,
    );
    return status;
  } catch (error) {
    deps.log(describeFailure(error));
    return interrupt.signal.aborted ? 130 : 1;
  } finally {
    releaseLock?.();
    stopListening();
  }
}

function runProcess(
  command: string,
  args: readonly string[],
  options: {
    environment?: Record<string, string | undefined>;
    input?: Buffer | string;
    capture: boolean;
    detached?: boolean;
    signal?: AbortSignal;
  },
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, [...args], {
      env: (options.environment ?? process.env) as NodeJS.ProcessEnv,
      stdio: options.capture ? ["pipe", "pipe", "pipe"] : "inherit",
      detached: options.detached,
    });
    const stop = () => child.kill("SIGTERM");
    options.signal?.addEventListener("abort", stop);
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(options.input);
    const done = (status: number | null) => {
      options.signal?.removeEventListener("abort", stop);
      resolve({ status, stdout, stderr });
    };
    child.on("error", (error) => {
      stderr += error.message;
      done(null);
    });
    child.on("close", done);
  });
}

const root = new URL("../../", import.meta.url);
const readOptional = (path: string | URL): Buffer | undefined => {
  try {
    return readFileSync(path);
  } catch {
    return undefined;
  }
};

/** In the same folder as the library package, so every checkout of the project on this machine sees it. */
export const LOCK_PATH = join(homedir(), ".cache", "waldorf-moved-clock", "run.lock");

export function fileLock(path: string): RunLock {
  return {
    path,
    create: (content) => {
      mkdirSync(dirname(path), { recursive: true });
      try {
        writeFileSync(path, content, { flag: "wx" });
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
      }
    },
    read: () => readOptional(path)?.toString("utf8"),
    remove: () => rmSync(path, { force: true }),
  };
}

export function defaultMovedClockDeps(): MovedClockDeps {
  return {
    lock: fileLock(LOCK_PATH),
    pid: process.pid,
    docker: (args, input) => runProcess("docker", args, { input, capture: true, detached: true }),
    connect: (settings) => connectLocalStack(settings, connectPostgres),
    node: (args, environment, options) =>
      runProcess(process.execPath, args, { environment, ...options }),
    onInterrupt: (handler) => {
      // `on`, not `once`: a second Ctrl-C must not kill the command in the middle of the cleanup.
      const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
      for (const signal of signals) process.on(signal, handler);
      return () => {
        for (const signal of signals) process.off(signal, handler);
      };
    },
    settings: () =>
      loadToolingSettings({
        environment: process.env,
        readFile: (path) => readOptional(new URL(path, root))?.toString("utf8"),
      }),
    readFile: readOptional,
    librarySha256: LIBRARY_SHA256,
    environment: process.env,
    platform: { arch: process.arch },
    scripts: () =>
      (
        JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
          scripts: Record<string, string>;
        }
      ).scripts,
    now: () => Date.now(),
    sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    log: (line) => console.log(line),
  };
}

await runAsCommand(import.meta, () =>
  runMovedClock(process.argv.slice(2), defaultMovedClockDeps()),
);
