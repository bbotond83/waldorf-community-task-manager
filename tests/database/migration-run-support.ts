import { join } from "node:path";
import pg from "pg";
import { FIXTURE_FOLDER, REPOSITORY_ROOT } from "../../scripts/spreadsheet-load/file-gate.ts";
import {
  connectWithListener,
  type DatabaseClient,
  localSettings,
  run,
} from "../../scripts/spreadsheet-load/runner.ts";
import { resetWorkerData } from "../../scripts/db/worker.ts";
import { ORGANIZATION, SUPER_ADMIN, uuid, YEAR_1 } from "./directory-support.ts";
import { bindSchema, ensureAccount } from "./stack-support.ts";
import { TEST_FINGERPRINT_KEY } from "./fingerprint-support.ts";
import { FINGERPRINT_KEY_SETTING, readFingerprintKey } from "../../src/data/family-fingerprint.ts";

/**
 * Helpers of the tests that run the whole one-off load against the real local database (U15). They run in `worker_3`
 * only: a run needs a database with exactly one community, so they prepare it themselves, and the default schema is
 * never touched. Every record is invented.
 */
export const RUN_SCHEMA = "worker_3";
export const GARDEN_GROUP = uuid(9001);
export const FIXTURE_WORKBOOK = join(REPOSITORY_ROOT, FIXTURE_FOLDER, "workbook.xlsx");
export const FIXTURE_MAPPING = join(REPOSITORY_ROOT, FIXTURE_FOLDER, "mapping.json");

/** Empties the worker schema and gives it one community, a school year, the mapped group and a super admin. */
export async function prepareOneCommunity(db: pg.Client): Promise<void> {
  await bindSchema(db, RUN_SCHEMA);
  await resetWorkerData(db, RUN_SCHEMA);
  await db.query("insert into organizations (id, name) values ($1, 'Test iskola')", [ORGANIZATION]);
  await db.query(
    "insert into school_years (id, organization_id, name, starts_on, ends_on) values ($1, $2, '2026/2027', '2026-09-01', '2027-06-30')",
    [YEAR_1, ORGANIZATION],
  );
  await db.query(
    "insert into groups (id, organization_id, school_year_id, name, description) values ($1, $2, $3, 'Kitalált kertész csoport', 'Kitalált csoport.')",
    [GARDEN_GROUP, ORGANIZATION, YEAR_1],
  );
  await ensureAccount(db, { id: SUPER_ADMIN, organization: ORGANIZATION });
  await db.query(
    "insert into app_role_grants (subject_id, role, scope_type, scope_id, organization_id) values ($1, 'super_admin', 'organization', $2, $2)",
    [SUPER_ADMIN, ORGANIZATION],
  );
  await db.query(
    "insert into app_authorization_versions (subject_id, authorization_version) select subject_id, 1 from app_role_grants on conflict do nothing",
  );
}

export interface LoadRun {
  readonly code: number;
  readonly lines: readonly string[];
}

/**
 * Starts the Runner as the command does, with the real guard, settings and its own connection, except that the
 * connection looks in the worker schema. `onConnect` hands the test the connection's client.
 */
export async function runLoad(
  workbook: string,
  mapping: string,
  onConnect: (client: pg.Client) => void = () => undefined,
): Promise<LoadRun> {
  const lines: string[] = [];
  const code = await run({
    args: ["--workbook", workbook, "--mapping", mapping],
    write: (line) => lines.push(line),
    settings: () => localSettings(),
    // The invented test key (data safety U2), never the owner's own.
    fingerprintKey: () => readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: TEST_FINGERPRINT_KEY }),
    connect: async (url) => {
      const client = new pg.Client({
        connectionString: url,
        options: `-c search_path=${RUN_SCHEMA}`,
      });
      const connection = await connectWithListener(client as unknown as DatabaseClient);
      onConnect(client);
      return connection;
    },
  });
  return { code, lines };
}
