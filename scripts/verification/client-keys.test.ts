import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { CI_KEY_MARKERS, main, scanClientKeys } from "./client-keys.ts";

/** A temporary `.next/static` with the given files, removed after the callback. */
function withStatic<T>(files: Record<string, string>, run: (directory: string) => T): T {
  const directory = mkdtempSync(join(tmpdir(), "client-keys-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(join(directory, name, ".."), { recursive: true });
      writeFileSync(join(directory, name), content);
    }
    return run(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// Built from parts so this file holds nothing shaped like a real key.
const JWT = [
  "eyJ",
  "hbGciOiJIUzI1NiJ9",
  ".",
  "eyJyb2xlIjoiYW5vbiJ9",
  ".",
  "c2lnbmF0dXJlLXZhbHVl",
].join("");

describe("client-file key scan (NFR2.2)", () => {
  it("finds a CI marker value in a browser file and names the file, not the value", () => {
    const findings = withStatic(
      { "chunks/app.js": `var k="${CI_KEY_MARKERS[0]}";` },
      (directory) => scanClientKeys({ directory }).findings,
    );
    assert.deepEqual(findings, ["chunks/app.js contains a CI key marker"]);
    assert.equal(findings.join("").includes(CI_KEY_MARKERS[0]!), false);
  });

  it("finds a JWT-shaped string and a key value of the build environment", () => {
    const found = withStatic(
      { "a.js": `x="${JWT}"`, "b.js": "y='real-local-key-value-0123456789'" },
      (directory) =>
        scanClientKeys({
          directory,
          environment: { SUPABASE_ANON_KEY: "real-local-key-value-0123456789" },
        }).findings,
    );
    assert.deepEqual(found, [
      "a.js contains a JWT-shaped string",
      "b.js contains a key value of the build environment",
    ]);
  });

  it("finds each key prefix", () => {
    for (const prefix of ["sb_publishable_", "sb_secret_"]) {
      const findings = withStatic(
        { "c.js": `z="${prefix}abc"` },
        (directory) => scanClientKeys({ directory }).findings,
      );
      assert.deepEqual(findings, [`c.js contains a ${prefix} key`], prefix);
    }
  });

  it("passes a clean build, and ignores environment values that are too short to be keys", () => {
    const result = withStatic({ "chunks/ok.js": "console.log('hello', 'short')" }, (directory) =>
      scanClientKeys({
        directory,
        environment: { SUPABASE_ANON_KEY: "short", APP_SESSION_SECRET: "" },
      }),
    );
    assert.deepEqual(result, { findings: [], scanned: 1 });
  });

  it("fails clearly on an empty or missing folder, so it never passes by looking at nothing", async () => {
    const empty = withStatic({}, (directory) => scanClientKeys({ directory }));
    assert.equal(empty.scanned, 0);
    assert.match(empty.findings[0]!, /run the production build first/);
    const lines: string[] = [];
    assert.equal(
      await main(join(tmpdir(), "client-keys-does-not-exist"), {}, (l) => lines.push(l)),
      1,
    );
    assert.match(lines[0]!, /^CLIENT_KEYS_FOUND no browser files/);
  });

  it("the command prints OK with the file count for a clean build and findings otherwise", async () => {
    const lines: string[] = [];
    const clean = await withStatic({ "x.js": "1" }, (directory) =>
      main(directory, {}, (l) => lines.push(l)),
    );
    assert.equal(clean, 0);
    assert.equal(lines[0], "CLIENT_KEYS_OK scanned 1 browser files");
    const dirty = await withStatic({ "x.js": JWT }, (directory) =>
      main(directory, {}, (l) => lines.push(l)),
    );
    assert.equal(dirty, 1);
    assert.match(lines[1]!, /^CLIENT_KEYS_FOUND x\.js contains a JWT/);
  });
});
