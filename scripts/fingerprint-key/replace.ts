import { readFileSync } from "node:fs";
import {
  FINGERPRINT_KEY_SETTING,
  keyCheckValue,
  readFingerprintKey,
} from "../../src/data/family-fingerprint.ts";
import {
  describeFailure,
  loadToolingSettings,
  type Log,
  parseArguments,
  parseEnvFile,
  PUBLIC_ENV_FILE,
  runAsCommand,
  SCHEMA_NAME,
  type SqlClient,
  ToolingError,
} from "../db/common.ts";
import { connectPostgres } from "../db/postgres.ts";

/**
 * `npm run fingerprint-key:replace` (data safety U2, BR1.2; security-design.md S1, S3): makes the database accept the key
 * now in the local settings, by overwriting the check value it keeps. Runs as the system role. Every earlier block was
 * made with the old key and stops matching, so the command is refused while any block exists unless the owner confirms.
 */
export const REPLACE_HELP = `Usage: npm run fingerprint-key:replace -- [--schema <name>] [--confirm-blocks-lost]

Makes the database accept the family fingerprint key that is now in ${PUBLIC_ENV_FILE} (or in the
${FINGERPRINT_KEY_SETTING} environment setting), replacing the key check it recorded earlier.

Every earlier block of a removed family was made with the old key and stops matching after the
replacement, so a removed family could be loaded again. While any block exists the command is
refused unless you add --confirm-blocks-lost.

  --schema <name>          schema of the database (default: public)
  --confirm-blocks-lost    replace even though earlier blocks stop matching
  --help                   show this text`;

export interface ReplaceKeyDeps {
  connect: (url: string) => Promise<SqlClient>;
  readFile: (path: string) => string | undefined;
  environment: Readonly<Record<string, string | undefined>>;
  log: Log;
}

export function defaultReplaceKeyDeps(): ReplaceKeyDeps {
  return {
    connect: connectPostgres,
    readFile: (path) => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return undefined;
      }
    },
    environment: process.env,
    log: (line) => console.log(line),
  };
}

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;

export async function replaceKey(argv: readonly string[], deps: ReplaceKeyDeps): Promise<number> {
  const { flags } = parseArguments(argv);
  if (flags.has("help")) {
    deps.log(REPLACE_HELP);
    return 0;
  }
  let client: SqlClient | undefined;
  let inTransaction = false;
  const secrets: string[] = [];
  try {
    const schema = typeof flags.get("schema") === "string" ? String(flags.get("schema")) : "public";
    if (!SCHEMA_NAME.test(schema)) {
      throw new ToolingError("arguments", "--schema must be a lowercase identifier.");
    }
    const confirmed = flags.get("confirm-blocks-lost") === true;

    const fromFile = parseEnvFile(deps.readFile(PUBLIC_ENV_FILE) ?? "")[FINGERPRINT_KEY_SETTING];
    const key = readFingerprintKey({
      [FINGERPRINT_KEY_SETTING]: deps.environment[FINGERPRINT_KEY_SETTING] || fromFile,
    });
    if (!key.ok) {
      throw new ToolingError(
        "key",
        `${FINGERPRINT_KEY_SETTING} is missing or is not 64 hexadecimal characters; nothing was changed. ` +
          'Run "npm run fingerprint-key:create" or put back the key from your password manager.',
      );
    }
    const checkValue = keyCheckValue(key.key);

    const settings = loadToolingSettings(deps);
    secrets.push(settings.databaseUrl);
    client = await deps.connect(settings.databaseUrl);
    const s = quote(schema);

    await client.query("begin");
    inTransaction = true;
    // Loads, runs and the first-use insert all wait while the check is replaced.
    await client.query(`lock table ${s}.fingerprint_key_check in exclusive mode`);
    const stored = await client.query(`select check_value from ${s}.fingerprint_key_check`);
    if (stored.rows[0]?.check_value === checkValue) {
      await client.query("rollback");
      inTransaction = false;
      deps.log("The database already accepts this key; nothing was changed.");
      return 0;
    }
    const blocks = await client.query(
      `select count(*)::int as blocks from ${s}.blocked_family_names`,
    );
    const count = Number(blocks.rows[0]?.blocks ?? 0);
    if (count > 0 && !confirmed) {
      throw new ToolingError(
        "blocks",
        `${count} blocked family name(s) exist. They were made with the old key and stop matching after a ` +
          "replacement, so those removed families could be loaded again. Nothing was changed; add " +
          "--confirm-blocks-lost to replace anyway.",
        { blocks: String(count) },
      );
    }
    await client.query(
      `insert into ${s}.fingerprint_key_check (id, check_value) values (true, $1)
         on conflict (id) do update set check_value = excluded.check_value, recorded_at = now()`,
      [checkValue],
    );
    await client.query("commit");
    inTransaction = false;
    deps.log(
      count > 0
        ? `The database now accepts the key in ${PUBLIC_ENV_FILE}. Every earlier block (${count}) stops matching.`
        : `The database now accepts the key in ${PUBLIC_ENV_FILE}. There were no earlier blocks.`,
    );
    return 0;
  } catch (error) {
    if (inTransaction) await client?.query("rollback").catch(() => undefined);
    deps.log(describeFailure(error, secrets));
    return 1;
  } finally {
    await client?.end();
  }
}

await runAsCommand(import.meta, () => replaceKey(process.argv.slice(2), defaultReplaceKeyDeps()));
