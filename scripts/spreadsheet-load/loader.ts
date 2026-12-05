import type { SqlClient } from "../db/common.ts";
import type { BookPayload } from "./planner-books.ts";
import type { FamilyPayload } from "./planner-families.ts";
import type { TodoPayload } from "./planner-todos.ts";

/**
 * The only code of the load that calls the database to load (NFR1.7, NFR3.2): the five service-only functions of C17,
 * one at a time, every value bound as a parameter. A database or driver error becomes a fixed code here and its own
 * message goes no further (NFR1.1).
 */
export type DatabaseFailure = "database_failed" | "connection_lost" | "fingerprint_key_invalid";

export class LoaderFailure extends Error {
  readonly code: DatabaseFailure;

  constructor(code: DatabaseFailure) {
    super(code);
    this.name = "LoaderFailure";
    this.code = code;
  }
}

/** The one connection of a run, which also tells whether it has been lost. */
export interface Connection extends SqlClient {
  readonly isLost: () => boolean;
}

/** A load function's answer (C17). Only fixed codes and identifiers come back. */
export interface Answer {
  readonly state: string;
  readonly reference: string | null;
  readonly code: string | null;
  readonly field?: string;
  readonly reason?: string;
}

export interface Loader {
  /** The database's key check (data safety U2, W1 step 3): once, before the first family. */
  checkKey(): Promise<Answer>;
  loadFamily(sourceKey: string, payload: FamilyPayload): Promise<Answer>;
  loadTodo(sourceKey: string, payload: TodoPayload): Promise<Answer>;
  loadBook(sourceKey: string, payload: BookPayload): Promise<Answer>;
  findParent(fullName: string): Promise<Answer>;
  recordRun(counts: string): Promise<Answer>;
}

const CALLS = {
  checkKey: "select migration_load_key_check($1) as result",
  loadFamily: "select migration_load_family($1, $2::uuid, $3::jsonb, $4) as result",
  loadTodo: "select migration_load_todo($1, $2::uuid, $3::jsonb) as result",
  loadBook: "select migration_load_book($1, $2::uuid, $3::jsonb) as result",
  findParent: "select migration_find_parent($1::uuid, $2) as result",
  recordRun: "select migration_record_run($1::uuid, $2) as result",
} as const;

const optionalText = (value: unknown) => typeof value === "string" || value === undefined;

function isAnswer(value: unknown): value is Answer {
  if (typeof value !== "object" || value === null) return false;
  const { state, reference, code, field, reason } = value as Record<string, unknown>;
  return (
    typeof state === "string" &&
    (reference === null || typeof reference === "string") &&
    (code === null || typeof code === "string") &&
    optionalText(field) &&
    optionalText(reason)
  );
}

/**
 * `checkValue` is the fingerprint key's check value (BR1.3), sent with the key check and with every family; the key
 * itself never reaches the database.
 */
export function createLoader(
  connection: Connection,
  organizationId: string,
  checkValue: string,
): Loader {
  const failure = (): LoaderFailure =>
    new LoaderFailure(connection.isLost() ? "connection_lost" : "database_failed");

  async function call(sql: string, values: unknown[]): Promise<Answer> {
    let result: unknown;
    try {
      result = (await connection.query(sql, values)).rows[0]?.result;
    } catch {
      throw failure();
    }
    if (!isAnswer(result)) throw failure();
    return result;
  }

  const load = (sql: string) => (sourceKey: string, payload: object) =>
    call(sql, [sourceKey, organizationId, JSON.stringify(payload)]);

  return {
    checkKey: () => call(CALLS.checkKey, [checkValue]),
    loadFamily: (sourceKey, payload) =>
      call(CALLS.loadFamily, [sourceKey, organizationId, JSON.stringify(payload), checkValue]),
    loadTodo: load(CALLS.loadTodo),
    loadBook: load(CALLS.loadBook),
    findParent: (fullName) => call(CALLS.findParent, [organizationId, fullName]),
    recordRun: (counts) => call(CALLS.recordRun, [organizationId, counts]),
  };
}
