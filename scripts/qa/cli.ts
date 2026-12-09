import { createHash, randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  mkdtempSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "node:net";
import pg from "pg";
import { parseEnvFile } from "../db/common.ts";
import { retireQueuedMail } from "./retire-queued-mail.ts";
import { checkSeedData } from "./seed-check.ts";
import { QA_SEED_SIZE, actorsFor, seedArguments } from "./seed-plan.ts";
import {
  assessSmoke,
  fileHash,
  harnessDigest,
  verifyVendoredSkills,
  type BrowserBinding,
  type BrowserReport,
} from "./evidence.ts";
import {
  assertQaBindings,
  assertQaConfig,
  assertQaEnvironment,
  cleanProcessEnvironment,
  type QaConfig,
  type PortBindings,
} from "./environment.ts";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
export const RUNTIME = join(ROOT, ".qa/runtime");
export const APP = join(RUNTIME, "app");
const STACK = join(RUNTIME, "stack");
const STATE = join(RUNTIME, "state.json");
const ENVIRONMENT = join(RUNTIME, "environment.json");
const OWNER = createHash("sha256").update(ROOT).digest("hex");
const OWNER_LABEL = "org.waldorf.independent-qa.workspace";
const configValue: unknown = JSON.parse(
  readFileSync(join(ROOT, "verification/independent/config.json"), "utf8"),
);
assertQaConfig(configValue);
export const CONFIG: QaConfig = configValue;

function developerResources() {
  return {
    containers: run("docker", [
      "ps",
      "-a",
      "--filter",
      "name=_waldorf-community-task-manager$",
      "--format",
      "{{.Names}} {{.ID}}",
    ])
      .split("\n")
      .filter(Boolean)
      .sort(),
    environmentFiles: Object.fromEntries(
      [".env.local", ".env.database.local", ".env.service.local"].map((file) => [
        file,
        existsSync(join(ROOT, file)) ? hash(join(ROOT, file)) : null,
      ]),
    ),
  };
}

function qaRecord(): string {
  const space = readFileSync(join(ROOT, "aidlc/active-space"), "utf8").trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(space)) throw new Error("QA_RECORD_REFUSED: invalid active space");
  const intent = readFileSync(
    join(ROOT, `aidlc/spaces/${space}/intents/active-intent`),
    "utf8",
  ).trim();
  if (!/^\d{6}-[a-zA-Z0-9_-]+$/.test(intent))
    throw new Error("QA_RECORD_REFUSED: invalid active intent");
  const record = join(ROOT, `aidlc/spaces/${space}/intents/${intent}`);
  if (!existsSync(join(record, "aidlc-state.md")) || realpathSync(record) !== record) {
    throw new Error("QA_RECORD_REFUSED: an existing engine-owned intent record is required");
  }
  return join(record, "qa-setup");
}

function context(): void {
  const record = qaRecord();
  mkdirSync(record, { recursive: true });
  const file = join(ROOT, "_bmad/custom/config.toml");
  const text = readFileSync(file, "utf8");
  if (!/^test_artifacts = /m.test(text)) throw new Error("QA_TEA_CONFIG_MISSING");
  writeFileSync(
    file,
    text.replace(
      /^test_artifacts = .*$/m,
      `test_artifacts = ${JSON.stringify(record.replace(ROOT, "{project-root}"))}`,
    ),
  );
  console.log(
    JSON.stringify({ sourceSha: CONFIG.sourceSha, record, appUrl: "http://127.0.0.1:3200" }),
  );
}

interface State {
  version: 1;
  owner: string;
  sourceSha: string;
  sourceTree: string;
  lockfileSha256: string;
  preparedAt?: string;
  appPid?: number;
}

const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const privateJson = (path: string, value: unknown) => {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  chmodSync(path, 0o600);
};

function safeRuntime(): void {
  mkdirSync(RUNTIME, { recursive: true, mode: 0o700 });
  if (realpathSync(RUNTIME) !== RUNTIME)
    throw new Error("QA_RUNTIME_REFUSED: no symlinks in the runtime path");
  chmodSync(RUNTIME, 0o700);
}

function run(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; log?: string; input?: string } = {},
): string {
  try {
    const output = execFileSync(command, args, {
      cwd: options.cwd ?? ROOT,
      env: options.env ?? cleanProcessEnvironment(process.env, {}),
      encoding: "utf8",
      timeout: 600_000,
      maxBuffer: 128 * 1024 * 1024,
      input: options.input,
      stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });
    if (options.log) writeFileSync(join(RUNTIME, options.log), output, { mode: 0o600 });
    return output.trim();
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string };
    const log = options.log ?? "last-command.log";
    writeFileSync(join(RUNTIME, log), `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`, {
      mode: 0o600,
    });
    throw new Error(`QA_COMMAND_FAILED: ${command}; private diagnostic log: .qa/runtime/${log}`);
  }
}

function state(): State {
  const value = JSON.parse(readFileSync(STATE, "utf8")) as State;
  if (value.version !== 1 || value.owner !== OWNER || value.sourceSha !== CONFIG.sourceSha) {
    throw new Error("QA_STATE_REFUSED: runtime belongs to another workspace or source version");
  }
  return value;
}

export function qaEnvironment(): Record<string, string> {
  state();
  const values = JSON.parse(readFileSync(ENVIRONMENT, "utf8")) as Record<string, string>;
  assertQaEnvironment(CONFIG, values);
  return values;
}

function supabase(args: string[]): string {
  const bin = join(RUNTIME, "bin");
  mkdirSync(bin, { recursive: true, mode: 0o700 });
  const realDocker = realpathSync(run("which", ["docker"]));
  const shim = `#!/usr/bin/env node\nimport { main } from ${JSON.stringify(pathToFileURL(join(ROOT, "scripts/qa/docker-shim.mjs")).href)};\nmain(process.argv.slice(2));\n`;
  writeFileSync(join(bin, "docker"), shim, { mode: 0o700 });
  return run(
    join(ROOT, "node_modules/.bin/supabase"),
    ["--workdir", STACK, "--network-id", CONFIG.network, ...args],
    {
      env: {
        ...cleanProcessEnvironment(process.env, {}),
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        WALDORF_QA_DOCKER: realDocker,
        SUPABASE_HOME: join(RUNTIME, "supabase-home"),
      },
    },
  );
}

function network(): void {
  const names = run("docker", ["network", "ls", "--format", "{{.Name}}"]);
  if (!names.split("\n").includes(CONFIG.network)) {
    run("docker", [
      "network",
      "create",
      "--driver",
      "bridge",
      "--label",
      `${OWNER_LABEL}=${OWNER}`,
      "--opt",
      "com.docker.network.bridge.host_binding_ipv4=127.0.0.1",
      CONFIG.network,
    ]);
  }
  const actual = JSON.parse(
    run("docker", ["network", "inspect", "--format", "{{json .}}", CONFIG.network]),
  );
  if (
    actual.Labels?.[OWNER_LABEL] !== OWNER ||
    actual.Options?.["com.docker.network.bridge.host_binding_ipv4"] !== "127.0.0.1"
  ) {
    throw new Error(
      "QA_NETWORK_REFUSED: name is in use without this workspace's loopback-only ownership",
    );
  }
}

export function assertRunningStack(): string[] {
  const names = run("docker", ["ps", "--format", "{{.Names}}"])
    .split("\n")
    .filter((name) => name.startsWith("supabase_") && name.endsWith(`_${CONFIG.projectId}`));
  if (names.length === 0) throw new Error("QA_STACK_NOT_RUNNING: run npm run qa:prepare");
  const bindings: PortBindings[] = [];
  for (const name of names) {
    const detail = JSON.parse(
      run("docker", ["inspect", "--format", "{{json .NetworkSettings}}", name]),
    );
    if (Object.keys(detail.Networks).length !== 1 || !detail.Networks[CONFIG.network]) {
      throw new Error("QA_NETWORK_REFUSED: service must belong only to the dedicated QA network");
    }
    bindings.push(detail.Ports);
  }
  assertQaBindings(CONFIG, bindings);
  return names;
}

async function portAvailable(port: number): Promise<void> {
  await new Promise<void>((accept, reject) => {
    const server = createServer();
    server.once("error", () =>
      reject(new Error(`QA_PORT_BUSY: ${port}; no existing process was stopped`)),
    );
    server.listen(port, "127.0.0.1", () => server.close(() => accept()));
  });
}

async function healthy(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2500) })).ok;
  } catch {
    return false;
  }
}

function ownsApp(pid: number): boolean {
  try {
    const command = run("ps", ["-p", String(pid), "-o", "command="]);
    return (
      command.includes(join(ROOT, "scripts/qa/server.mjs")) &&
      command.includes(APP) &&
      command.includes(OWNER)
    );
  } catch {
    return false;
  }
}

async function startApp(): Promise<void> {
  const current = state();
  const values = qaEnvironment();
  assertRunningStack();
  if (!existsSync(join(APP, ".next/BUILD_ID")))
    throw new Error("QA_BUILD_MISSING: run npm run qa:prepare");
  if (current.appPid && ownsApp(current.appPid)) {
    if (await healthy(`${values.APP_PUBLIC_URL}/api/readiness`)) return;
    throw new Error("QA_APP_NOT_READY: stop the owned QA server before retrying preparation");
  }
  await portAvailable(CONFIG.ports.app);
  const log = openSync(join(RUNTIME, "app-server.log"), "a", 0o600);
  const child = spawn(
    process.execPath,
    [join(ROOT, "scripts/qa/server.mjs"), APP, String(CONFIG.ports.app), OWNER],
    {
      cwd: APP,
      env: cleanProcessEnvironment(process.env, values),
      detached: true,
      stdio: ["ignore", log, log],
    },
  );
  closeSync(log);
  if (!child.pid) throw new Error("QA_APP_START_FAILED");
  current.appPid = child.pid;
  privateJson(STATE, current);
  child.unref();
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    if (await healthy(`${values.APP_PUBLIC_URL}/api/readiness`)) return;
    await new Promise((accept) => setTimeout(accept, 500));
  }
  throw new Error("QA_APP_START_TIMEOUT: see .qa/runtime/app-server.log");
}

async function resetMailQueue(values: Record<string, string>): Promise<void> {
  const client = new pg.Client({
    connectionString: values.DATABASE_URL,
    application_name: "waldorf-independent-qa-reset",
  });
  await client.connect();
  try {
    const retired = await retireQueuedMail(client);
    console.log(`[qa] Cancelled waiting test emails: ${JSON.stringify(retired)}`);
  } finally {
    await client.end();
  }
}

async function checkSeededData(values: Record<string, string>, parentEmail: string): Promise<void> {
  const client = new pg.Client({
    connectionString: values.DATABASE_URL,
    application_name: "waldorf-independent-qa-seed-check",
  });
  await client.connect();
  try {
    const { activeFamilies } = await checkSeedData(client, CONFIG.schema, parentEmail);
    console.log(
      `[qa] Seed check passed: ${activeFamilies} active families, a future published week`,
    );
  } finally {
    await client.end();
  }
}

async function reset(): Promise<void> {
  state();
  assertRunningStack();
  await resetMailQueue(qaEnvironment());
}

async function prepare(): Promise<void> {
  safeRuntime();
  verifyVendoredSkills(ROOT);
  const baseline = join(RUNTIME, "developer-before.json");
  if (!existsSync(baseline)) privateJson(baseline, developerResources());
  if (existsSync(STATE)) state();
  console.log("[qa] Checking the frozen source and dependency lock");
  run("git", ["cat-file", "-e", `${CONFIG.sourceSha}^{commit}`]);
  if (!existsSync(APP)) {
    const staging = mkdtempSync(join(RUNTIME, "app-export-"));
    const archive = join(RUNTIME, "snapshot.tar");
    const entries = run("git", ["ls-tree", "--name-only", CONFIG.sourceSha]).split("\n");
    const selected = [
      "app",
      "src",
      "scripts",
      "tests",
      "supabase",
      "public",
      "package.json",
      "package-lock.json",
      "next.config.ts",
      "tsconfig.json",
      "next-env.d.ts",
      "proxy.ts",
      ".nvmrc",
      ".npmrc",
      ".env.example",
      "AGENTS.md",
      "DESIGN.md",
      "README.md",
      "eslint.config.mjs",
      "vitest.config.ts",
      "playwright.config.ts",
      "stylelint.config.mjs",
    ].filter((name) => entries.includes(name));
    const verification = run("git", [
      "ls-tree",
      "-r",
      "--name-only",
      CONFIG.sourceSha,
      "verification",
    ])
      .split("\n")
      .filter((name) => /^verification\/[^/]+\.json$/.test(name));
    try {
      run("git", [
        "archive",
        "--format=tar",
        "--output",
        archive,
        CONFIG.sourceSha,
        ...selected,
        ...verification,
      ]);
      run("tar", ["-xf", archive, "-C", staging]);
      symlinkSync(join(ROOT, "node_modules"), join(staging, "node_modules"), "dir");
      renameSync(staging, APP);
    } finally {
      rmSync(archive, { force: true });
      rmSync(staging, { recursive: true, force: true });
    }
  }
  if (hash(join(APP, "package-lock.json")) !== hash(join(ROOT, "package-lock.json"))) {
    throw new Error(
      "QA_LOCK_MISMATCH: the frozen application needs its own locked dependency installation",
    );
  }
  const current: State = existsSync(STATE)
    ? state()
    : {
        version: 1,
        owner: OWNER,
        sourceSha: CONFIG.sourceSha,
        sourceTree: run("git", ["rev-parse", `${CONFIG.sourceSha}^{tree}`]),
        lockfileSha256: hash(join(APP, "package-lock.json")),
      };
  privateJson(STATE, current);
  const stackConfig = join(STACK, "supabase");
  mkdirSync(join(stackConfig, "templates"), { recursive: true, mode: 0o700 });
  const toml = readFileSync(join(APP, "supabase/config.toml"), "utf8")
    .replace('project_id = "waldorf-community-task-manager"', `project_id = "${CONFIG.projectId}"`)
    .replaceAll("54321", String(CONFIG.ports.api))
    .replaceAll("54322", String(CONFIG.ports.database))
    .replaceAll("54320", "55320")
    .replaceAll("54324", String(CONFIG.ports.mail))
    .replaceAll("54325", String(CONFIG.ports.smtp))
    .replaceAll("127.0.0.1:3000", "127.0.0.1:3200");
  if (!toml.includes(`project_id = "${CONFIG.projectId}"`) || /\b5432[01245]\b/.test(toml)) {
    throw new Error("QA_STACK_CONFIG_REFUSED: developer-stack identifiers survived rendering");
  }
  writeFileSync(join(stackConfig, "config.toml"), toml);
  const roles = readFileSync(join(APP, "supabase/roles.sql"), "utf8");
  writeFileSync(join(stackConfig, "roles.sql"), roles);
  writeFileSync(
    join(stackConfig, "templates/recovery.html"),
    readFileSync(join(APP, "supabase/templates/recovery.html")),
  );
  console.log("[qa] Starting the owned loopback-only Supabase stack");
  network();
  // The copied roles.sql creates PostgREST's worker schemas during fresh database initialization.
  supabase(["start"]);
  try {
    assertRunningStack();
  } catch (error) {
    supabase(["stop"]);
    throw error;
  }
  const status = parseEnvFile(supabase(["status", "-o", "env"]));
  const old = existsSync(ENVIRONMENT)
    ? (JSON.parse(readFileSync(ENVIRONMENT, "utf8")) as Record<string, string>)
    : {};
  const values: Record<string, string> = {
    SUPABASE_URL: status.API_URL ?? "",
    DATABASE_URL: status.DB_URL ?? "",
    SUPABASE_ANON_KEY: status.ANON_KEY ?? "",
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY ?? "",
    DATABASE_SCHEMA: CONFIG.schema,
    APP_HOST: "127.0.0.1",
    APP_PORT: String(CONFIG.ports.app),
    APP_PUBLIC_URL: `http://127.0.0.1:${CONFIG.ports.app}`,
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(CONFIG.ports.smtp),
    SMTP_FROM: "no-reply@example.test",
    APP_SESSION_SECRET: old.APP_SESSION_SECRET ?? randomBytes(32).toString("hex"),
    FAMILY_FINGERPRINT_KEY: old.FAMILY_FINGERPRINT_KEY ?? randomBytes(32).toString("hex"),
  };
  assertQaEnvironment(CONFIG, values);
  privateJson(ENVIRONMENT, values);
  const env = cleanProcessEnvironment(process.env, values);
  console.log("[qa] Migrating only the QA database; seeding fictitious accounts");
  for (const schema of ["public", "worker_1", "worker_2", "worker_3", "worker_4"]) {
    run(
      process.execPath,
      ["--experimental-strip-types", "scripts/db/migrate.ts", "--schema", schema],
      { cwd: APP, env, log: `migrate-${schema}.log` },
    );
  }
  await resetMailQueue(values);
  const seedStarted = Date.now();
  run(process.execPath, seedArguments(CONFIG.schema), { cwd: APP, env, log: "seed.log" });
  console.log(`[qa] Seeded the ${QA_SEED_SIZE} set in ${Date.now() - seedStarted} ms`);
  const fixture = await import(pathToFileURL(join(APP, "scripts/db/seed/index.ts")).href);
  const actors = actorsFor(fixture, CONFIG.schema);
  privateJson(join(RUNTIME, "actors.json"), actors);
  await checkSeededData(values, (actors["parent-1"] as { email: string }).email);
  if (!existsSync(join(APP, ".next/BUILD_ID"))) {
    console.log("[qa] Building the frozen application in its own directory");
    rmSync(join(APP, ".next"), { recursive: true, force: true });
    run("npm", ["run", "build"], { cwd: APP, env, log: "build.log" });
  }
  await startApp();
  current.preparedAt = new Date().toISOString();
  // startApp recorded its PID; retain it when finalizing preparation.
  privateJson(STATE, { ...state(), preparedAt: current.preparedAt });
  console.log("QA_PREPARED: http://127.0.0.1:3200; mail catcher http://127.0.0.1:55324");
}

async function status(): Promise<void> {
  if (!existsSync(STATE)) {
    console.log(JSON.stringify({ prepared: false, sourceSha: CONFIG.sourceSha }));
    return;
  }
  const current = state();
  const values = qaEnvironment();
  const containers = assertRunningStack();
  const appReady = await healthy(`${values.APP_PUBLIC_URL}/api/readiness`);
  const mailReady = await healthy(`http://127.0.0.1:${CONFIG.ports.mail}/`);
  const before = JSON.parse(readFileSync(join(RUNTIME, "developer-before.json"), "utf8"));
  const resourcesPreserved = JSON.stringify(developerResources()) === JSON.stringify(before);
  console.log(
    JSON.stringify(
      {
        prepared: Boolean(current.preparedAt),
        sourceSha: current.sourceSha,
        preparedAt: current.preparedAt,
        appReady,
        mailReady,
        loopbackOnly: true,
        containers,
        appUrl: values.APP_PUBLIC_URL,
        mailUrl: `http://127.0.0.1:${CONFIG.ports.mail}`,
        developerResourcesPreserved: resourcesPreserved,
      },
      null,
      2,
    ),
  );
  if (!appReady || !mailReady) process.exitCode = 1;
}

async function writeReadyEvidence(): Promise<void> {
  verifyVendoredSkills(ROOT);
  const current = state();
  const values = qaEnvironment();
  const containers = assertRunningStack();
  const reportFile = join(RUNTIME, "browser-results.json");
  const report: BrowserReport = JSON.parse(readFileSync(reportFile, "utf8"));
  const binding: BrowserBinding = JSON.parse(
    readFileSync(join(RUNTIME, "browser-binding.json"), "utf8"),
  );
  const smoke = assessSmoke({
    report,
    binding,
    reportHash: fileHash(reportFile),
    currentHarness: harnessDigest(ROOT),
    sourceSha: current.sourceSha,
    preparedAt: current.preparedAt ?? "",
  });
  const appReady = await healthy(`${values.APP_PUBLIC_URL}/api/readiness`);
  const mailReady = await healthy(`http://127.0.0.1:${CONFIG.ports.mail}/`);
  const before = JSON.parse(readFileSync(join(RUNTIME, "developer-before.json"), "utf8"));
  const resourcesPreserved = JSON.stringify(developerResources()) === JSON.stringify(before);
  const ready = smoke.ready && appReady && mailReady && resourcesPreserved;
  const output = {
    schemaVersion: 1,
    scope: "environment-preparation",
    generatedAt: new Date().toISOString(),
    sourceSha: current.sourceSha,
    sourceTree: current.sourceTree,
    lockfileSha256: current.lockfileSha256,
    build: "next build",
    fixture: { kind: "fictitious", size: QA_SEED_SIZE, schema: CONFIG.schema },
    loopbackOnly: true,
    containers,
    appReady,
    mailReady,
    developerResourcesPreserved: resourcesPreserved,
    harnessDigest: binding.harnessBefore,
    browserSmoke: smoke,
    outcome: ready ? "READY" : "NOT_READY",
    businessCampaign: "NOT_RUN",
    limitations: [
      "Safari on actual Apple devices not run",
      "Hosted integrations not run",
      "Smoke is not business acceptance",
    ],
  };
  const record = qaRecord();
  mkdirSync(record, { recursive: true });
  const path = join(record, "environment-preparation.json");
  writeFileSync(path, JSON.stringify(output, null, 2) + "\n");
  console.log(`QA_ENVIRONMENT_EVIDENCE: ${output.outcome}; ${path}`);
  if (!ready) process.exitCode = 1;
}

async function evidence(): Promise<void> {
  try {
    await writeReadyEvidence();
  } catch (error) {
    const record = qaRecord();
    mkdirSync(record, { recursive: true });
    const reason = error instanceof Error ? /^QA_[A-Z_]+/.exec(error.message)?.[0] : undefined;
    const output = {
      schemaVersion: 1,
      scope: "environment-preparation",
      generatedAt: new Date().toISOString(),
      sourceSha: CONFIG.sourceSha,
      harnessDigest: harnessDigest(ROOT),
      outcome: "NOT_READY",
      businessCampaign: "NOT_RUN",
      reason: reason ?? "MISSING_OR_INVALID_EXECUTION_EVIDENCE",
    };
    writeFileSync(
      join(record, "environment-preparation.json"),
      JSON.stringify(output, null, 2) + "\n",
    );
    console.log(`QA_ENVIRONMENT_EVIDENCE: NOT_READY; ${record}/environment-preparation.json`);
    process.exitCode = 1;
  }
}

function stop(): void {
  const current = state();
  if (current.appPid && ownsApp(current.appPid)) process.kill(current.appPid, "SIGTERM");
  supabase(["stop"]);
  delete current.appPid;
  privateJson(STATE, current);
  console.log("QA_STOPPED: QA data retained; developer stack unchanged");
}

export async function main(argv: string[]): Promise<void> {
  const [command] = argv;
  const usage = "Usage: npm run qa:<prepare|status|start|stop|context|evidence|reset>";
  if (argv.length !== 1) throw new Error(usage);
  if (command === "prepare") await prepare();
  else if (command === "reset") await reset();
  else if (command === "status") await status();
  else if (command === "start") await startApp();
  else if (command === "stop") stop();
  else if (command === "context") context();
  else if (command === "evidence") await evidence();
  else throw new Error(usage);
}

if (import.meta.main) {
  await main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "QA_FAILED");
    process.exitCode = 1;
  });
}
