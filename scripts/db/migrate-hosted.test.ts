import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { QueryResult, SqlClient } from "./common.ts";
import pg from "pg";
import { readHostedDatabase, readHostedDatabaseUrl } from "./hosted-settings.ts";
import { main, MIGRATE_HOSTED_HELP, type MigrateHostedDeps } from "./migrate-hosted.ts";
import { checksumOf, type MigrationFile } from "./runner.ts";

// Built from parts so the file holds no address that looks like a real connection string.
const PASSWORD = ["pooler", "password", "for", "tests"].join("-");
const HOSTED_URL = `postgresql://postgres.project:${PASSWORD}@pooler.example.test:5432/postgres`;

const file = (name: string, sql: string): MigrationFile => ({
  name,
  sql,
  checksum: checksumOf(sql),
});
const FILES = [
  file("20260101_a.sql", "create table a (id int);"),
  file("20260102_b.sql", "create table b (id int);"),
];

/** A fake pooler connection: which files the record holds, and which statement fails with server text. */
function setup(
  options: {
    applied?: Record<string, string>;
    tracking?: boolean;
    failOn?: string;
    environment?: Record<string, string | undefined>;
    connectError?: Error;
  } = {},
) {
  const statements: string[] = [];
  const lines: string[] = [];
  let connectedTo = "";
  let connectedTls: unknown;
  let ended = 0;
  const client: SqlClient = {
    async query(sql): Promise<QueryResult> {
      statements.push(sql);
      if (options.failOn && sql.includes(options.failOn)) {
        throw new Error(`relation "secret_table" violates something at ${HOSTED_URL}`);
      }
      if (sql.includes("to_regclass"))
        return { rows: [{ present: options.tracking ?? true }], rowCount: 1 };
      if (sql.includes("applied_migrations where schema_name")) {
        return {
          rows: Object.entries(options.applied ?? {}).map(([filename, checksum]) => ({
            filename,
            checksum,
          })),
          rowCount: 0,
        };
      }
      if (sql.includes("information_schema.tables")) return { rows: [{ count: 0 }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    async end() {
      ended += 1;
    },
  };
  let clock = 0;
  const deps: MigrateHostedDeps = {
    connect: async (url, tls) => {
      connectedTo = url;
      connectedTls = tls;
      if (options.connectError) throw options.connectError;
      return client;
    },
    readFiles: () => FILES,
    environment: options.environment ?? { DATABASE_URL: HOSTED_URL },
    log: (line) => lines.push(line),
    now: () => (clock += 3),
    migrationsDirectory: "unused",
  };
  return {
    deps,
    lines,
    statements,
    connected: () => connectedTo,
    tls: () => connectedTls,
    ended: () => ended,
  };
}

const output = (lines: readonly string[]) => lines.join("\n");

describe("hosted migration tool (FR2.3, FR2.4, FR2.6, FR8.3)", () => {
  it("refuses an address on this machine before connecting", async () => {
    for (const host of ["127.0.0.1", "localhost", "[::1]", "127.0.0.2"]) {
      const run = setup({
        environment: { DATABASE_URL: `postgresql://postgres:${PASSWORD}@${host}:54322/postgres` },
      });
      assert.equal(await main([], run.deps), 1, host);
      assert.equal(run.connected(), "", host);
      assert.equal(run.lines.at(-1), "MIGRATION FAILED step=settings setting=DATABASE_URL");
    }
  });

  it("refuses sslmode=disable and any setting that could redirect the connection", async () => {
    for (const query of [
      "sslmode=disable",
      "sslmode=prefer",
      "host=elsewhere",
      "sslmode=require&hostaddr=1.2.3.4",
    ]) {
      const run = setup({ environment: { DATABASE_URL: `${HOSTED_URL}?${query}` } });
      assert.equal(await main([], run.deps), 1, query);
      assert.equal(run.connected(), "", query);
    }
    for (const bad of [
      "",
      "not an address",
      "https://pooler.example.test/postgres",
      "postgresql://a,b/x",
    ]) {
      assert.throws(() => readHostedDatabaseUrl({ DATABASE_URL: bad }), /DATABASE_URL/, bad);
    }
  });

  it("adds sslmode=require when it is missing and keeps verify-full", async () => {
    const run = setup({ applied: Object.fromEntries(FILES.map((f) => [f.name, f.checksum])) });
    assert.equal(await main([], run.deps), 0);
    assert.equal(new URL(run.connected()).searchParams.get("sslmode"), "require");
    const full = readHostedDatabaseUrl({ DATABASE_URL: `${HOSTED_URL}?sslmode=verify-full` });
    assert.equal(new URL(full).searchParams.get("sslmode"), "verify-full");
  });

  it("applies the pending files to schema public and prints only file names and counts", async () => {
    const run = setup({ applied: { [FILES[0]!.name]: FILES[0]!.checksum } });
    assert.equal(await main([], run.deps), 0);
    assert.ok(run.statements.includes(FILES[1]!.sql));
    assert.ok(!run.statements.includes(FILES[0]!.sql));
    assert.deepEqual(run.lines.slice(0, 2), [
      `up-to-date ${FILES[0]!.name}`,
      `applied ${FILES[1]!.name}`,
    ]);
    assert.match(run.lines[2]!, /^migrations: 1 applied, 1 up to date \(\d+ ms\)$/);
    assert.ok(run.statements.some((sql) => sql.includes("set_config('search_path'")));
    assert.equal(output(run.lines).includes(PASSWORD), false);
    assert.equal(run.ended(), 1);
  });

  it("names a failing file and nothing of the server's text", async () => {
    const run = setup({ failOn: "create table b" });
    assert.equal(await main([], run.deps), 1);
    assert.equal(run.lines.at(-1), `MIGRATION FAILED step=apply file=${FILES[1]!.name}`);
    assert.doesNotMatch(output(run.lines), /secret_table|pooler\.example|password/);
    const down = setup({ connectError: new Error(`could not reach ${HOSTED_URL}`) });
    assert.equal(await main([], down.deps), 1);
    assert.equal(down.lines.at(-1), "MIGRATION FAILED step=connect");
  });

  it("refuses an applied file that changed, before anything is applied", async () => {
    const run = setup({ applied: { [FILES[0]!.name]: "0".repeat(64) } });
    assert.equal(await main([], run.deps), 1);
    assert.equal(run.lines.at(-1), `MIGRATION FAILED step=check-files file=${FILES[0]!.name}`);
    assert.ok(!run.statements.includes(FILES[1]!.sql));
  });

  it("--check applies nothing and exits 1 with pending files, also on an empty database", async () => {
    const run = setup({ applied: { [FILES[0]!.name]: FILES[0]!.checksum } });
    assert.equal(await main(["--check"], run.deps), 1);
    assert.deepEqual(run.lines, ["pending=1"]);
    assert.ok(!run.statements.some((sql) => sql.startsWith("create") || sql.includes("insert")));
    const empty = setup({ tracking: false });
    assert.equal(await main(["--check"], empty.deps), 1);
    assert.deepEqual(empty.lines, ["pending=2"]);
    const changed = setup({
      applied: { [FILES[0]!.name]: "0".repeat(64), [FILES[1]!.name]: FILES[1]!.checksum },
    });
    assert.equal(await main(["--check"], changed.deps), 1);
    assert.deepEqual(changed.lines, [`changed ${FILES[0]!.name}`, "pending=0"]);
  });

  it("--check exits 0 when every file is applied, and help names the mode", async () => {
    const run = setup({ applied: Object.fromEntries(FILES.map((f) => [f.name, f.checksum])) });
    assert.equal(await main(["--check"], run.deps), 0);
    assert.deepEqual(run.lines, ["pending=0"]);
    const help = setup();
    assert.equal(await main(["--help"], help.deps), 0);
    assert.equal(help.lines[0], MIGRATE_HOSTED_HELP);
    assert.match(MIGRATE_HOSTED_HELP, /--check/);
  });
});

describe("the hosted database certificate (DATABASE_CA_CERT)", () => {
  const CA = ["-----BEGIN CERTIFICATE-----", "aW52ZW50ZWQ=", "-----END CERTIFICATE-----"].join(
    "\n",
  );

  it("passes the authority to the connection with verification on, and the driver keeps it", async () => {
    const run = setup({ environment: { DATABASE_URL: HOSTED_URL, DATABASE_CA_CERT: `${CA}\n` } });
    await main([], run.deps);
    assert.deepEqual(run.tls(), { ca: CA, rejectUnauthorized: true });
    assert.equal(new URL(run.connected()).searchParams.has("sslmode"), false);
    // The driver lets sslmode in the address override the option, so check what it would really use.
    const database = readHostedDatabase({ DATABASE_URL: HOSTED_URL, DATABASE_CA_CERT: CA });
    const client = new pg.Client({ connectionString: database.url, ssl: database.ssl });
    assert.deepEqual((client as unknown as { ssl: unknown }).ssl, {
      ca: CA,
      rejectUnauthorized: true,
    });
  });

  it("keeps the verified sslmode when no certificate is set", async () => {
    const run = setup({ environment: { DATABASE_URL: HOSTED_URL, DATABASE_CA_CERT: "" } });
    await main([], run.deps);
    assert.equal(run.tls(), undefined);
    assert.equal(new URL(run.connected()).searchParams.get("sslmode"), "require");
  });

  it("refuses a value that is not a certificate, before connecting", async () => {
    const run = setup({ environment: { DATABASE_URL: HOSTED_URL, DATABASE_CA_CERT: "off" } });
    assert.equal(await main([], run.deps), 1);
    assert.equal(run.lines.at(-1), "MIGRATION FAILED step=settings setting=DATABASE_CA_CERT");
    assert.equal(run.connected(), "");
  });
});
