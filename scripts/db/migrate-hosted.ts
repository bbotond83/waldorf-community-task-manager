import { fileURLToPath } from "node:url";
import { parseArguments, runAsCommand, type Log, type SqlClient, ToolingError } from "./common.ts";
import { type DatabaseTls, readHostedDatabase } from "./hosted-settings.ts";
import { FRESH_SCHEMA_SETTINGS } from "./migrate.ts";
import { connectPostgres } from "./postgres.ts";
import {
  applyMigrations,
  type MigrationFile,
  readMigrationFiles,
  TRACKING_SCHEMA,
} from "./runner.ts";

export const MIGRATE_HOSTED_HELP = `Usage: npm run db:migrate:hosted [-- --check]

Applies the files in supabase/migrations/ to the hosted database (schema public), in file-name
order, with the same runner and checksum record as "npm run db:migrate". It is run only by the
approved release workflow, which holds DATABASE_URL (the session pooler address).

It refuses an address on this machine and any TLS setting other than sslmode=require or
sslmode=verify-full (sslmode=require is added when missing). DATABASE_CA_CERT (not a secret) may hold the
database provider's certificate authority in PEM form; the server certificate is then verified against it. Files already applied are skipped; a
file that changed after it was applied, or that fails, stops the run with its name and exit code 1.
The output holds file names and counts only: no address, password or server text.

  --check   apply nothing; print pending=<n> and exit 1 when a file is not applied yet
  --help    show this text`;

/** The hosted database has one schema, the one the data API exposes. */
export const HOSTED_SCHEMA = "public";

export interface MigrateHostedDeps {
  connect: (url: string, tls?: DatabaseTls) => Promise<SqlClient>;
  readFiles: (directory: string) => MigrationFile[];
  environment: Readonly<Record<string, string | undefined>>;
  log: Log;
  now: () => number;
  migrationsDirectory: string;
}

export function defaultMigrateHostedDeps(): MigrateHostedDeps {
  return {
    connect: (url, tls) => connectPostgres(url, undefined, tls),
    readFiles: readMigrationFiles,
    environment: process.env,
    log: (line) => console.log(line),
    now: () => Date.now(),
    migrationsDirectory: fileURLToPath(new URL("../../supabase/migrations", import.meta.url)),
  };
}

/** Files not applied yet, and applied files whose content changed since (by name). Applies nothing. */
async function compare(
  client: SqlClient,
  files: readonly MigrationFile[],
): Promise<{ pending: string[]; changed: string[] }> {
  const present = await client.query("select to_regclass($1) is not null as present", [
    `${TRACKING_SCHEMA}.applied_migrations`,
  ]);
  const applied = new Map<string, string>();
  if (present.rows[0]?.present === true) {
    const rows = await client.query(
      `select filename, checksum from ${TRACKING_SCHEMA}.applied_migrations where schema_name = $1`,
      [HOSTED_SCHEMA],
    );
    for (const row of rows.rows) applied.set(String(row.filename), String(row.checksum));
  }
  return {
    pending: files.filter((file) => !applied.has(file.name)).map((file) => file.name),
    changed: files
      .filter((file) => applied.has(file.name) && applied.get(file.name) !== file.checksum)
      .map((file) => file.name),
  };
}

/** One line for a failure: the step and, when known, the file. Never the server's text or a setting's value. */
function failureLine(error: unknown, step: string): string {
  if (error instanceof ToolingError) {
    const file = error.detail.file ? ` file=${error.detail.file}` : "";
    const setting = error.detail.setting ? ` setting=${error.detail.setting}` : "";
    return `MIGRATION FAILED step=${error.step}${file}${setting}`;
  }
  return `MIGRATION FAILED step=${step}`;
}

export async function main(
  argv: readonly string[],
  deps: MigrateHostedDeps = defaultMigrateHostedDeps(),
): Promise<number> {
  const { flags } = parseArguments(argv);
  if (flags.has("help")) {
    deps.log(MIGRATE_HOSTED_HELP);
    return 0;
  }
  const check = flags.has("check");
  let client: SqlClient | undefined;
  let step = "settings";
  try {
    const database = readHostedDatabase(deps.environment);
    step = "read-files";
    const files = deps.readFiles(deps.migrationsDirectory);
    step = "connect";
    client = await deps.connect(database.url, database.ssl);

    if (check) {
      step = "check";
      const { pending, changed } = await compare(client, files);
      for (const name of changed) deps.log(`changed ${name}`);
      deps.log(`pending=${pending.length}`);
      return pending.length > 0 || changed.length > 0 ? 1 : 0;
    }

    step = "apply";
    const started = deps.now();
    // The runner's own lines can name the schema and timings only, but its failures carry server text: they are
    // reduced to the step and file name below, and its progress lines are replaced by plain file lists.
    const result = await applyMigrations({
      client,
      schema: HOSTED_SCHEMA,
      files,
      log: () => undefined,
      now: deps.now,
      freshSchemaSettings: FRESH_SCHEMA_SETTINGS,
    });
    for (const name of result.upToDate) deps.log(`up-to-date ${name}`);
    for (const name of result.applied) deps.log(`applied ${name}`);
    deps.log(
      `migrations: ${result.applied.length} applied, ${result.upToDate.length} up to date (${deps.now() - started} ms)`,
    );
    return 0;
  } catch (error) {
    deps.log(failureLine(error, step));
    return 1;
  } finally {
    await client?.end().catch(() => undefined);
  }
}

await runAsCommand(import.meta, () => main(process.argv.slice(2)));
