import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildFixture, SOURCE_FILE, WORKBOOK_FILE, writeFixture } from "./build-fixture.ts";
import { FIXTURE_FOLDER, REPOSITORY_ROOT } from "./file-gate.ts";

const committed = (name: string) => join(REPOSITORY_ROOT, FIXTURE_FOLDER, name);

describe("the fixture generator", () => {
  it("writes the committed workbook again from its text source", () => {
    const folder = mkdtempSync(join(tmpdir(), "u15-fixture-"));
    try {
      copyFileSync(committed(SOURCE_FILE), join(folder, SOURCE_FILE));
      writeFixture(folder);
      assert.ok(
        readFileSync(join(folder, WORKBOOK_FILE)).equals(readFileSync(committed(WORKBOOK_FILE))),
      );
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("gives the same bytes every time, and other bytes for another source", () => {
    const source = readFileSync(committed(SOURCE_FILE), "utf8");
    assert.ok(buildFixture(source).equals(buildFixture(source)));
    assert.equal(
      buildFixture(source).equals(buildFixture(source.replace("Kitalált Mese", "Kitalált Más"))),
      false,
    );
  });
});
