import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PUBLIC_ENV_FILE } from "../db/common.ts";
import { createKey, type CreateKeyDeps } from "./create.ts";

/** Invented keys for tests only; never a real one. */
const NEW_KEY = "0123456789abcdef".repeat(4);
const OLD_KEY = "fedcba9876543210".repeat(4);

function fake(initial: string | undefined, randomHex = () => NEW_KEY) {
  const files: Record<string, string> = initial === undefined ? {} : { [PUBLIC_ENV_FILE]: initial };
  const lines: string[] = [];
  const writes: string[] = [];
  const deps: CreateKeyDeps = {
    readFile: (path) => files[path],
    writeSecretFile: (path, content) => {
      writes.push(path);
      files[path] = content;
    },
    randomHex,
    log: (line) => lines.push(line),
  };
  return { deps, files, lines, writes };
}

describe("fingerprint-key:create (data safety U2, BR1.2)", () => {
  it("adds a new key to the local settings file, keeps the rest, and never prints it", () => {
    const run = fake("SUPABASE_URL=http://127.0.0.1:54321\nDATABASE_SCHEMA=public");
    assert.equal(createKey([], run.deps), 0);
    assert.equal(
      run.files[PUBLIC_ENV_FILE],
      `SUPABASE_URL=http://127.0.0.1:54321\nDATABASE_SCHEMA=public\nFAMILY_FINGERPRINT_KEY=${NEW_KEY}\n`,
    );
    const output = run.lines.join("\n");
    assert.equal(output.includes(NEW_KEY), false);
    assert.match(output, /password manager/);
  });

  it("creates the file when there is none", () => {
    const run = fake(undefined);
    assert.equal(createKey([], run.deps), 0);
    assert.equal(run.files[PUBLIC_ENV_FILE], `FAMILY_FINGERPRINT_KEY=${NEW_KEY}\n`);
  });

  it("writes only once: an existing key is kept and nothing is written", () => {
    const run = fake(`FAMILY_FINGERPRINT_KEY=${OLD_KEY}\n`);
    assert.equal(createKey([], run.deps), 0);
    assert.deepEqual(run.writes, []);
    assert.equal(run.files[PUBLIC_ENV_FILE], `FAMILY_FINGERPRINT_KEY=${OLD_KEY}\n`);
    assert.equal(run.lines.join("\n").includes(OLD_KEY), false);
    // A second run after a first one also keeps the first key.
    const twice = fake("");
    assert.equal(createKey([], twice.deps), 0);
    assert.equal(createKey([], { ...twice.deps, randomHex: () => OLD_KEY }), 0);
    assert.equal(twice.files[PUBLIC_ENV_FILE], `FAMILY_FINGERPRINT_KEY=${NEW_KEY}\n`);
    assert.equal(twice.writes.length, 1);
  });

  it("refuses to overwrite a malformed key and never prints it", () => {
    const run = fake("FAMILY_FINGERPRINT_KEY=not-a-key-value\n");
    assert.equal(createKey([], run.deps), 1);
    assert.deepEqual(run.writes, []);
    const output = run.lines.join("\n");
    assert.match(output, /^FAILED step=check-existing/);
    assert.equal(output.includes("not-a-key-value"), false);
  });

  it("refuses a generated value that is not a key", () => {
    const run = fake("", () => "short");
    assert.equal(createKey([], run.deps), 1);
    assert.deepEqual(run.writes, []);
  });

  it("shows its help and changes nothing", () => {
    const run = fake("");
    assert.equal(createKey(["--help"], run.deps), 0);
    assert.match(run.lines[0]!, /^Usage: npm run fingerprint-key:create/);
    assert.deepEqual(run.writes, []);
  });
});
