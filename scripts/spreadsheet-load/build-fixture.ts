import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_FOLDER, REPOSITORY_ROOT } from "./file-gate.ts";
import { buildWorkbook, type WorkbookSpec } from "./test-workbook.ts";

/**
 * Regenerates the invented workbook from its readable text source (NFR1.5). Run it after changing the source:
 * `node --experimental-strip-types scripts/spreadsheet-load/build-fixture.ts`. It is not part of a run of the load.
 */
export const SOURCE_FILE = "workbook-source.json";
export const WORKBOOK_FILE = "workbook.xlsx";

/** The workbook a text source describes. The same source always gives the same bytes. */
export function buildFixture(source: string): Buffer {
  return buildWorkbook(JSON.parse(source) as WorkbookSpec);
}

export function writeFixture(folder: string = join(REPOSITORY_ROOT, FIXTURE_FOLDER)): void {
  const source = readFileSync(join(folder, SOURCE_FILE), "utf8");
  writeFileSync(join(folder, WORKBOOK_FILE), buildFixture(source));
}

if (import.meta.main) writeFixture();
