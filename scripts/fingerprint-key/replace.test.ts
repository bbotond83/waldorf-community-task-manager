import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FINGERPRINT_KEY_SETTING,
  keyCheckValue,
  readFingerprintKey,
} from "../../src/data/family-fingerprint.ts";
import { PUBLIC_ENV_FILE, SERVICE_ENV_FILE, type SqlClient } from "../db/common.ts";
import { replaceKey, type ReplaceKeyDeps } from "./replace.ts";

/** Invented values for tests only; never a real key. */
const NEW_KEY = "0123456789abcdef".repeat(4);
const DATABASE_URL = "postgresql://postgres:invented-password@127.0.0.1:54322/postgres";

const checkOf = (hex: string) => {
  const key = readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: hex });
  assert.ok(key.ok);
  return keyCheckValue(key.key);
};

interface Database {
  stored?: string;
  blocks?: number;
  failOn?: RegExp;
}

/** `key` null: the settings file holds no key line. */
function fake(database: Database, key: string | null = NEW_KEY) {
  const statements: { sql: string; values: readonly unknown[] }[] = [];
  const lines: string[] = [];
  let ended = 0;
  const client: SqlClient = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (database.failOn?.test(sql)) throw new Error(`invented failure ${DATABASE_URL}`);
      if (sql.startsWith("select check_value")) {
        const rows = database.stored === undefined ? [] : [{ check_value: database.stored }];
        return { rows, rowCount: rows.length };
      }
      if (sql.startsWith("select count(*)")) {
        return { rows: [{ blocks: database.blocks ?? 0 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    end: async () => {
      ended += 1;
    },
  };
  const files: Record<string, string> = {
    [PUBLIC_ENV_FILE]:
      "SUPABASE_URL=http://127.0.0.1:54321\nSUPABASE_ANON_KEY=invented-public\n" +
      (key === null ? "" : `FAMILY_FINGERPRINT_KEY=${key}\n`),
    [SERVICE_ENV_FILE]: `DATABASE_URL=${DATABASE_URL}\n`,
  };
  const deps: ReplaceKeyDeps = {
    connect: async () => client,
    readFile: (path) => files[path],
    environment: {},
    log: (line) => lines.push(line),
  };
  const output = () => lines.join("\n");
  return { deps, statements, lines, output, ended: () => ended };
}

const sqlOf = (run: ReturnType<typeof fake>) => run.statements.map((statement) => statement.sql);
const wrote = (run: ReturnType<typeof fake>) =>
  run.statements.some((statement) => statement.sql.startsWith("insert into"));

describe("fingerprint-key:replace (data safety U2, BR1.2)", () => {
  it("records the new key's check value when no block exists, and never prints the key", async () => {
    const run = fake({ stored: checkOf("fedcba9876543210".repeat(4)), blocks: 0 });
    assert.equal(await replaceKey([], run.deps), 0);
    const insert = run.statements.find((statement) => statement.sql.startsWith("insert into"));
    assert.deepEqual(insert?.values, [checkOf(NEW_KEY)]);
    assert.match(insert!.sql, /"public"\.fingerprint_key_check/);
    assert.equal(sqlOf(run).at(-1), "commit");
    assert.match(sqlOf(run)[1]!, /lock table "public"\.fingerprint_key_check in exclusive mode/);
    assert.equal(run.output().includes(NEW_KEY), false);
    assert.equal(JSON.stringify(run.statements).includes(NEW_KEY), false, "only the check value");
    assert.equal(run.ended(), 1);
  });

  it("is refused while any block exists, unless the owner confirms that the blocks are lost", async () => {
    const refused = fake({ stored: checkOf("fedcba9876543210".repeat(4)), blocks: 3 });
    assert.equal(await replaceKey([], refused.deps), 1);
    assert.equal(wrote(refused), false);
    assert.equal(sqlOf(refused).at(-1), "rollback");
    assert.match(refused.output(), /^FAILED step=blocks blocks=3: 3 blocked family name/);
    assert.match(refused.output(), /--confirm-blocks-lost/);

    const confirmed = fake({ stored: checkOf("fedcba9876543210".repeat(4)), blocks: 3 });
    assert.equal(await replaceKey(["--confirm-blocks-lost"], confirmed.deps), 0);
    assert.equal(wrote(confirmed), true);
    assert.match(confirmed.output(), /Every earlier block \(3\) stops matching/);
  });

  it("records the first check value when the database has none yet", async () => {
    const run = fake({ blocks: 0 });
    assert.equal(await replaceKey(["--schema", "worker_3"], run.deps), 0);
    assert.equal(wrote(run), true);
    assert.match(sqlOf(run).join("\n"), /"worker_3"\.blocked_family_names/);
  });

  it("changes nothing when the database already accepts the key", async () => {
    const run = fake({ stored: checkOf(NEW_KEY), blocks: 5 });
    assert.equal(await replaceKey([], run.deps), 0);
    assert.equal(wrote(run), false);
    assert.match(run.output(), /already accepts this key/);
  });

  it("refuses without a usable key before it connects", async () => {
    for (const key of [null, "abc", `${NEW_KEY}0`]) {
      const run = fake({}, key);
      assert.equal(await replaceKey([], run.deps), 1);
      assert.deepEqual(run.statements, []);
      assert.match(run.output(), /^FAILED step=key/);
      if (key) assert.equal(run.output().includes(key), false);
    }
  });

  it("refuses a bad schema name, rolls back on a failure and keeps the address out of the message", async () => {
    const schema = fake({});
    assert.equal(await replaceKey(["--schema", "Bad-Name"], schema.deps), 1);
    assert.deepEqual(schema.statements, []);

    const failing = fake({ failOn: /^insert into/ });
    assert.equal(await replaceKey([], failing.deps), 1);
    assert.equal(sqlOf(failing).at(-1), "rollback");
    assert.equal(failing.output().includes("invented-password"), false);
    assert.equal(failing.ended(), 1);
  });

  it("shows its help and connects to nothing", async () => {
    const run = fake({});
    assert.equal(await replaceKey(["--help"], run.deps), 0);
    assert.match(run.lines[0]!, /^Usage: npm run fingerprint-key:replace/);
    assert.deepEqual(run.statements, []);
  });
});
