import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import {
  type FingerprintKey,
  type FingerprintKeyResult,
  keyCheckValue,
  readFingerprintKey,
} from "../../src/data/family-fingerprint.ts";
import {
  loadToolingSettings,
  parseEnvFile,
  PUBLIC_ENV_FILE,
  type SqlClient,
  ToolingError,
} from "../db/common.ts";
import { connectLocalStack } from "../db/local-guard.ts";
import { foundParent, keyChecked, loadOutcome, type Outcome } from "./answers.ts";
import {
  type GateFs,
  type InputKind,
  nodeGateFs,
  readInput,
  REPOSITORY_ROOT,
} from "./file-gate.ts";
import { checkLayout, type Tables } from "./layout-check.ts";
import { TABS } from "./layout.ts";
import {
  type Answer,
  type Connection,
  createLoader,
  type Loader,
  LoaderFailure,
} from "./loader.ts";
import { type Mapping, readMapping } from "./mapping-reader.ts";
import { type BookOwnerPlan, planBookOwners, planBooks } from "./planner-books.ts";
import { type FamilyPlan, planFamilies } from "./planner-families.ts";
import { planTodos } from "./planner-todos.ts";
import {
  type FailedLoad,
  NO_COUNTS,
  type Problem,
  type RecordState,
  type ReportTab,
  type RowProblem,
  type RunFailure,
  type RunReport,
  stoppedReport,
  type TabCounts,
} from "./report.ts";
import { printReport, type Write } from "./reporter.ts";
import { comparisonForm } from "./tidy.ts";
import { readWorkbook } from "./workbook-reader.ts";

/**
 * One run of the one-off load, in the order of W1 (BR180.1, BR180.3, BR180.13 to BR180.15). Every whole-run check ends
 * before the Loader exists, so a failed one has no way to write (NFR5.3). Loading stops at the first database or
 * connection failure, with no retry (NFR5.1). Everything the run touches outside itself is passed in.
 */
export interface RunnerDependencies {
  readonly args: readonly string[];
  readonly write: Write;
  /** The database and service addresses the local-stack guard checks. */
  readonly settings: () => { readonly databaseUrl: string; readonly apiUrl: string };
  readonly connect: (url: string) => Promise<Connection>;
  readonly files?: GateFs;
  readonly repositoryRoot?: string;
  readonly readWorkbook?: typeof readWorkbook;
  /** The fingerprint key (data safety U2, BR1.2); by default from the environment, then the local settings file. */
  readonly fingerprintKey?: () => FingerprintKeyResult;
}

/** The part of a database client a run needs, with the event a lost connection raises. */
export interface DatabaseClient extends SqlClient {
  connect(): Promise<unknown>;
  on(event: "error", listener: (error: unknown) => void): unknown;
}

/**
 * The script's own connection (NFR5.1). A dropped connection also raises an `error` event, which would end the process
 * before any summary if nothing listened, so the listener is there before connecting. It keeps no message.
 */
export async function connectWithListener(client: DatabaseClient): Promise<Connection> {
  let lost = false;
  client.on("error", () => {
    lost = true;
  });
  try {
    await client.connect();
  } catch {
    throw new LoaderFailure("connection_lost");
  }
  return {
    query: async (sql, values) => {
      try {
        return await client.query(sql, values);
      } catch (error) {
        // A query on a connection that is gone fails with one of the driver's own connection errors.
        if (isConnectionError(error)) lost = true;
        throw error;
      }
    },
    end: () => client.end(),
    isLost: () => lost,
  };
}

/** The server ending the session (class 57P), a connection fault (class 08), or the driver saying it is closed. */
function isConnectionError(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  if (typeof code === "string" && /^(?:57P|08|ECONN|EPIPE)/.test(code)) return true;
  return (
    typeof message === "string" && /connection (?:terminated|error)|not queryable/i.test(message)
  );
}

export const connectToDatabase = (url: string): Promise<Connection> =>
  connectWithListener(new pg.Client({ connectionString: url }) as DatabaseClient);

/** The settings the other local tools use: the process environment first, then the ignored local files. */
export function localSettings(root: string = REPOSITORY_ROOT) {
  return loadToolingSettings({
    environment: process.env,
    readFile: (path) => {
      try {
        return readFileSync(join(root, path), "utf8");
      } catch {
        return undefined;
      }
    },
  });
}

/**
 * The fingerprint key as the owner keeps it: the process environment first, then the ignored local settings file that
 * `npm run fingerprint-key:create` writes. Only its validity leaves here, never its text.
 */
export function localFingerprintKey(root: string = REPOSITORY_ROOT): FingerprintKeyResult {
  let fromFile: Record<string, string> = {};
  try {
    fromFile = parseEnvFile(readFileSync(join(root, PUBLIC_ENV_FILE), "utf8"));
  } catch {
    // No settings file: only the environment counts.
  }
  return readFingerprintKey({ ...fromFile, ...pickDefined(process.env) });
}

const pickDefined = (environment: NodeJS.ProcessEnv): Record<string, string> =>
  Object.fromEntries(
    Object.entries(environment).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );

/** Exactly the two paths, each once. */
function parsePaths(args: readonly string[]): { workbook: string; mapping: string } | undefined {
  const paths: Partial<Record<string, string>> = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index]!;
    const value = args[index + 1];
    const known = flag === "--workbook" || flag === "--mapping";
    if (!known || !value || value.startsWith("--") || paths[flag] !== undefined) return undefined;
    paths[flag] = value;
  }
  const workbook = paths["--workbook"];
  const mapping = paths["--mapping"];
  return workbook && mapping ? { workbook, mapping } : undefined;
}

interface Inputs {
  readonly tables: Tables;
  readonly mapping: Mapping;
  readonly families: readonly FamilyPlan[];
}

type Prepared =
  | ({ readonly ok: true } & Inputs)
  | { readonly ok: false; readonly failure: RunFailure; readonly problems: readonly Problem[] };

/** W1 step 2: reads both files and finishes every whole-run check of their content. Nothing is written. */
function prepare(
  paths: { workbook: string; mapping: string },
  dependencies: RunnerDependencies,
  fingerprintKey: FingerprintKey,
): Prepared {
  const stop = (failure: RunFailure, problems: readonly Problem[] = []): Prepared => ({
    ok: false,
    failure,
    problems,
  });
  const files = dependencies.files ?? nodeGateFs;
  const read = (kind: InputKind, path: string) =>
    readInput(kind, path, files, dependencies.repositoryRoot ?? REPOSITORY_ROOT);
  const workbookFile = read("workbook", paths.workbook);
  if (!workbookFile.ok) return stop(workbookFile.failure);
  const mappingFile = read("mapping", paths.mapping);
  if (!mappingFile.ok) return stop(mappingFile.failure);

  const book = (dependencies.readWorkbook ?? readWorkbook)(
    workbookFile.data,
    Object.values(TABS).map((tab) => tab.name),
  );
  if (!book.ok) return stop(book.failure);
  const mapped = readMapping(mappingFile.data);
  if (!mapped.ok) return stop(mapped.failure, mapped.problems);
  const layout = checkLayout(book.sheets);
  if (!layout.ok) return stop(layout.failure, layout.problems);
  const families = planFamilies(layout.tables, mapped.mapping, fingerprintKey);
  if (!families.ok) return stop(families.failure, families.problems);
  return { ok: true, tables: layout.tables, mapping: mapped.mapping, families: families.families };
}

/** What has happened so far, so that a stopped run still prints its counts. */
interface Progress {
  readonly counts: Record<ReportTab, Mutable<TabCounts>>;
  readonly problems: RowProblem[];
  readonly typedOwnerRows: number[];
  failedLoad?: FailedLoad;
}

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };

const COUNTED = { loaded: "loaded", already: "alreadyLoaded", changed: "changed" } as const;

function count(
  progress: Progress,
  tab: ReportTab,
  outcome: Outcome,
  rows: readonly number[],
  reason?: RowProblem["reason"],
): void {
  if (outcome.kind !== "refused") {
    progress.counts[tab][COUNTED[outcome.kind]] += 1;
    return;
  }
  progress.counts[tab].refused += 1;
  progress.problems.push({
    kind: "rows",
    tab,
    rows,
    ...(outcome.field === undefined ? {} : { field: outcome.field }),
    reason: reason ?? outcome.reason,
  });
}

/** Records refused before anything was sent: counted once each, however many reasons they have. */
function countPlanRefusals(
  progress: Progress,
  tab: ReportTab,
  problems: readonly RowProblem[],
): void {
  progress.problems.push(...problems);
  // A family's problems share its rows; a duplicate group is refused row by row.
  const rows = new Set(
    problems.flatMap((problem) => (tab === "families" ? [problem.rows[0]!] : problem.rows)),
  );
  progress.counts[tab].refused += rows.size;
}

/**
 * Sends one request for planned rows, a record or a book owner lookup, and reads its answer. A failure of either names
 * the tab and rows, which come from the plan and never from the error.
 */
async function sendForRows<Result>(
  progress: Progress,
  tab: ReportTab,
  rows: readonly number[],
  send: () => Promise<Answer>,
  read: (answer: Answer) => Result,
): Promise<Result> {
  try {
    return read(await send());
  } catch (error) {
    progress.failedLoad = { tab, rows };
    throw error;
  }
}

/** W1 steps 3 to 5, one record at a time. A refused record is reported and the next one carries on. */
async function load(loader: Loader, inputs: Inputs, progress: Progress): Promise<void> {
  const { tables, mapping, families } = inputs;
  progress.counts.families.read = families.length;
  progress.counts.todo.read = tables.todo.length;
  progress.counts.books.read = tables.books.length;

  const familyIds = new Map<string, string>();
  for (const family of families) {
    if (family.kind === "refused") {
      countPlanRefusals(progress, "families", family.problems);
      continue;
    }
    const outcome = await sendForRows(
      progress,
      "families",
      family.rows,
      () => loader.loadFamily(family.sourceKey, family.payload),
      loadOutcome,
    );
    count(progress, "families", outcome, family.rows);
    if (outcome.kind !== "refused" && outcome.reference !== null) {
      familyIds.set(family.key, outcome.reference);
    }
  }

  const todos = planTodos(tables.todo, mapping, familyIds);
  countPlanRefusals(progress, "todo", todos.refused);
  for (const task of todos.tasks) {
    const outcome = await sendForRows(
      progress,
      "todo",
      [task.row],
      () => loader.loadTodo(task.sourceKey, task.payload),
      loadOutcome,
    );
    // A refusal for the owner is told with the reason the script knows.
    const ownerRefused = outcome.kind === "refused" && outcome.field === "owner";
    count(
      progress,
      "todo",
      outcome,
      [task.row],
      ownerRefused ? (task.ownerProblem ?? "owner_not_found") : undefined,
    );
  }

  const owners: BookOwnerPlan = planBookOwners(tables.books, mapping);
  countPlanRefusals(progress, "books", owners.refused);
  const parentIds = new Map<string, string>();
  for (const { ownerKey, name } of owners.owners) {
    if (name === null) continue;
    const ownerBooks = owners.rows.filter((book) => comparisonForm(book.owner) === ownerKey);
    const id = await sendForRows(
      progress,
      "books",
      ownerBooks.map((book) => book.row),
      () => loader.findParent(name),
      foundParent,
    );
    if (id !== null) parentIds.set(ownerKey, id);
  }
  const books = planBooks(owners, mapping, parentIds);
  // The rows refused at the first step are already counted.
  countPlanRefusals(
    progress,
    "books",
    books.refused.filter((problem) => !owners.refused.includes(problem)),
  );
  for (const book of books.books) {
    const outcome = await sendForRows(
      progress,
      "books",
      [book.row],
      () => loader.loadBook(book.sourceKey, book.payload),
      loadOutcome,
    );
    // A book sent without an owner and refused for that: no single parent was found.
    const noOwner =
      outcome.kind === "refused" &&
      outcome.field === "owner" &&
      book.payload.owner_parent_id === undefined &&
      !book.typedOwner;
    count(progress, "books", outcome, [book.row], noOwner ? "owner_not_found" : undefined);
    if (book.typedOwner && outcome.kind !== "refused") progress.typedOwnerRows.push(book.row);
  }
}

/** The run record's counts, in the one exact form the database accepts: numbers only. */
export function countsText(counts: Readonly<Record<ReportTab, TabCounts>>): string {
  return (["families", "todo", "books"] as const)
    .map((tab) => {
      const { loaded, alreadyLoaded, changed, refused } = counts[tab];
      const numbers =
        tab === "families"
          ? [loaded, alreadyLoaded, changed, refused]
          : [loaded, alreadyLoaded, refused];
      return `${tab}:${numbers.join(".")}`;
    })
    .join("_");
}

/** W1 step 6, once, even after a failure: loading has started, so the run is due a record. */
async function recordRun(loader: Loader, progress: Progress): Promise<RecordState> {
  try {
    const answer = await loader.recordRun(countsText(progress.counts));
    return answer.state === "success" ? "written" : "not_written";
  } catch {
    return "not_written";
  }
}

const failureCode = (error: unknown): RunFailure =>
  error instanceof LoaderFailure ? error.code : "unexpected_error";

async function loadAll(loader: Loader, inputs: Inputs): Promise<RunReport> {
  const progress: Progress = {
    counts: { families: { ...NO_COUNTS }, todo: { ...NO_COUNTS }, books: { ...NO_COUNTS } },
    problems: [],
    typedOwnerRows: [],
  };
  let failure: RunFailure | null = null;
  try {
    await load(loader, inputs, progress);
  } catch (error) {
    failure = failureCode(error);
  }
  const record = await recordRun(loader, progress);
  return { ...progress, failure, record };
}

/** Exactly one community (BR180.3), read on the guarded connection. */
async function onlyCommunity(connection: Connection): Promise<string | undefined> {
  let rows: Record<string, unknown>[];
  try {
    rows = (await connection.query("select id from organizations limit 2")).rows;
  } catch {
    throw new LoaderFailure(connection.isLost() ? "connection_lost" : "database_failed");
  }
  return rows.length === 1 ? String(rows[0]!.id) : undefined;
}

/** W1 step 1 for the database: the project's own local-stack guard, with its default checks. */
async function guardedConnection(dependencies: RunnerDependencies): Promise<Connection> {
  let connection: Connection | undefined;
  await connectLocalStack(dependencies.settings(), async (url) => {
    connection = await dependencies.connect(url);
    return connection;
  });
  return connection!;
}

async function loadInto(
  connection: Connection,
  inputs: Inputs,
  checkValue: string,
): Promise<RunReport> {
  const community = await onlyCommunity(connection);
  if (community === undefined) return stoppedReport("community_not_single");
  const loader = createLoader(connection, community, checkValue);
  // W1 step 3 (BR2.1): a different key stops the run before anything is written, not even the run record.
  try {
    keyChecked(await loader.checkKey());
  } catch (error) {
    return stoppedReport(failureCode(error));
  }
  return loadAll(loader, inputs);
}

async function report(dependencies: RunnerDependencies): Promise<RunReport> {
  const paths = parsePaths(dependencies.args);
  if (!paths) return stoppedReport("usage_invalid");
  // W1 step 2 (BR1.4): without a usable key nothing goes near the database.
  const key = (dependencies.fingerprintKey ?? localFingerprintKey)();
  if (!key.ok) return stoppedReport("fingerprint_key_invalid");
  const inputs = prepare(paths, dependencies, key.key);
  if (!inputs.ok) return stoppedReport(inputs.failure, inputs.problems);
  let connection: Connection;
  try {
    connection = await guardedConnection(dependencies);
  } catch (error) {
    // A guard's refusal has a plain message of its own, which is not printed here.
    return stoppedReport(
      error instanceof ToolingError ? "local_stack_refused" : failureCode(error),
    );
  }
  try {
    return await loadInto(connection, inputs, keyCheckValue(key.key));
  } finally {
    await connection.end().catch(() => undefined);
  }
}

/** Runs the load and prints its report. The returned number is the exit code (NFR4.3). */
export async function run(dependencies: RunnerDependencies): Promise<0 | 1> {
  let result: RunReport;
  try {
    result = await report(dependencies);
  } catch (error) {
    result = stoppedReport(failureCode(error));
  }
  return printReport(result, dependencies.write);
}

/** The command as the owner starts it. */
export function runCommand(args: readonly string[], write: Write): Promise<0 | 1> {
  return run({ args, write, settings: () => localSettings(), connect: connectToDatabase });
}
