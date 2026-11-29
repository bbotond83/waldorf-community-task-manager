// @vitest-environment node
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  buildFixture,
  SOURCE_FILE,
  WORKBOOK_FILE,
} from "../../scripts/spreadsheet-load/build-fixture.ts";
import {
  FIXTURE_FOLDER,
  NAMED_FIXTURES,
  REPOSITORY_ROOT,
} from "../../scripts/spreadsheet-load/file-gate.ts";
import { TABS } from "../../scripts/spreadsheet-load/layout.ts";
import { comparisonForm } from "../../scripts/spreadsheet-load/tidy.ts";

/**
 * Guards the invented fixtures folder (BR180.17; NFR1.4, NFR1.5): only the named files, a workbook that is exactly what
 * its readable source generates, and no contact that is not plainly invented. No check can recognise a real name; a
 * reviewer reads the text files for that.
 */
const MAPPING_FILE = "mapping.json";
const README_FILE = "README.md";
const fixtures = join(REPOSITORY_ROOT, FIXTURE_FOLDER);
const allowlist = JSON.parse(
  readFileSync(join(REPOSITORY_ROOT, "scripts/verification/privacy-allowlist.json"), "utf8"),
) as { phoneNumbers: string[]; emailDomains: string[] };

const digits = (value: string) => value.replace(/\D/g, "");
const allowedNumbers = new Set(allowlist.phoneNumbers.map(digits));
/** A numeric cell may have lost the leading zero its listed number has. */
const listed = (value: string) =>
  allowedNumbers.has(digits(value)) || allowedNumbers.has(`0${digits(value)}`);

function emailProblems(texts: readonly string[]): string[] {
  const addresses = texts.flatMap((text) => text.match(/[^\s"',;<>()]*@[^\s"',;<>()]*/g) ?? []);
  return addresses
    .filter((address) => {
      const domain = address.slice(address.lastIndexOf("@") + 1).toLowerCase();
      return !allowlist.emailDomains.includes(domain);
    })
    .map(() => "address outside the reserved example domains");
}

/**
 * Whole numbers of eight or more digits, written as numbers or inside a text. A date is not such a number, and neither
 * is a run made only of zeros, which is a cell number format.
 */
function longNumberProblems(values: readonly unknown[]): string[] {
  return values.flatMap((value) => {
    const found =
      typeof value === "number"
        ? Number.isInteger(value)
          ? [String(Math.abs(value))]
          : []
        : (
            String(value)
              .replace(/\b\d{4}[.-]\d{2}[.-]\d{2}\b/g, " ")
              .match(/\d[\d ()./+-]*\d/g) ?? []
          ).map(digits);
    return found
      .filter((number) => number.length >= 8 && !/^0+$/.test(number) && !listed(number))
      .map(() => "unlisted long number");
  });
}

/** Every non-empty cell of the parent tab's phone column, whatever its type, by what it stores. */
function phoneColumnProblems(book: XLSX.WorkBook): string[] {
  const name = book.SheetNames.find(
    (sheetName) => comparisonForm(sheetName) === comparisonForm(TABS.families.name),
  );
  if (name === undefined) return ["parent tab missing"];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name]!, { header: 1, raw: true });
  const [header = [], ...data] = rows;
  const column = header.indexOf(TABS.families.columns.phone);
  if (column < 0) return ["phone column missing"];
  return data
    .map((row) => row[column])
    .filter((value) => value !== undefined && value !== "")
    .filter((value) => !listed(String(value)))
    .map(() => "unlisted phone number");
}

const jsonValues = (value: unknown): unknown[] =>
  typeof value === "object" && value !== null ? Object.values(value).flatMap(jsonValues) : [value];

function folderProblems(folder: string): string[] {
  const names = readdirSync(folder).sort();
  if (JSON.stringify(names) !== JSON.stringify([...NAMED_FIXTURES].sort())) {
    return ["the folder does not hold exactly the named files"];
  }
  const text = (name: string) => readFileSync(join(folder, name), "utf8");
  const committed = readFileSync(join(folder, WORKBOOK_FILE));
  // The whole file, so a hidden sheet, comment, link, defined name or author name fails it too.
  const matches = committed.equals(buildFixture(text(SOURCE_FILE)))
    ? []
    : ["the workbook is not the one its source generates"];
  const book = XLSX.read(committed, { type: "buffer" });
  const cells = Object.values(book.Sheets).flatMap((sheet) =>
    Object.entries(sheet)
      .filter(([address]) => !address.startsWith("!"))
      .map(([, cell]) => (cell as XLSX.CellObject).v),
  );
  const mapping = jsonValues(JSON.parse(text(MAPPING_FILE)));
  return [
    ...matches,
    ...emailProblems([...NAMED_FIXTURES.filter((name) => name !== WORKBOOK_FILE).map(text)]),
    ...emailProblems(cells.map(String)),
    ...phoneColumnProblems(book),
    // The source and the note as whole texts, so what the workbook leaves out is read too.
    ...longNumberProblems([...cells, ...mapping, text(SOURCE_FILE), text(README_FILE)]),
  ];
}

const copies: string[] = [];
afterEach(() => {
  for (const folder of copies.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function copy(): string {
  const folder = mkdtempSync(join(tmpdir(), "u15-fixtures-"));
  copies.push(folder);
  for (const name of NAMED_FIXTURES) copyFileSync(join(fixtures, name), join(folder, name));
  return folder;
}

/** A copy whose source is changed and whose workbook is generated from the changed source. */
function regenerated(change: (source: string) => string): string {
  const folder = copy();
  const source = change(readFileSync(join(folder, SOURCE_FILE), "utf8"));
  writeFileSync(join(folder, SOURCE_FILE), source);
  writeFileSync(join(folder, WORKBOOK_FILE), buildFixture(source));
  return folder;
}

describe("the invented fixtures folder", () => {
  it("holds the named files, the generated workbook and only invented contacts", () => {
    expect(folderProblems(fixtures)).toEqual([]);
    expect(folderProblems(copy())).toEqual([]);
  });

  it("fails on an extra file", () => {
    const folder = copy();
    writeFileSync(join(folder, "extra.txt"), "x");
    expect(folderProblems(folder)).toEqual(["the folder does not hold exactly the named files"]);
  });

  it("fails on a workbook with a changed cell", () => {
    const folder = copy();
    const source = readFileSync(join(folder, SOURCE_FILE), "utf8");
    writeFileSync(
      join(folder, WORKBOOK_FILE),
      buildFixture(source.replace("Kitalált Mese", "Kitalált Kézzel Átírt")),
    );
    expect(folderProblems(folder)).toContain("the workbook is not the one its source generates");
  });

  it("fails on a workbook with a hidden author name", () => {
    const folder = copy();
    const book = XLSX.read(readFileSync(join(folder, WORKBOOK_FILE)), { type: "buffer" });
    book.Props = { Author: "Kitalált Rejtett Szerző" };
    writeFileSync(
      join(folder, WORKBOOK_FILE),
      XLSX.write(book, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer,
    );
    expect(folderProblems(folder)).toContain("the workbook is not the one its source generates");
  });

  it("fails on an address outside the reserved example domains", () => {
    // Built from parts, so this file itself holds no such address.
    const folder = regenerated((source) =>
      source.replace("kitalalt.dio.dani@example.test", ["kitalalt", "valodi.hu"].join("@")),
    );
    expect(folderProblems(folder)).toContain("address outside the reserved example domains");
  });

  it("fails on an unlisted numeric phone, in the phone column and anywhere else", () => {
    const inColumn = regenerated((source) => source.replace("6301234567", "6309999999"));
    // A long number is found twice: in the cell the workbook holds and in the source text.
    expect(folderProblems(inColumn)).toEqual([
      "unlisted phone number",
      "unlisted long number",
      "unlisted long number",
    ]);
    const elsewhere = regenerated((source) => source.replace("12000", "36709999999"));
    expect(folderProblems(elsewhere)).toEqual(["unlisted long number", "unlisted long number"]);
  });

  it("fails on an unlisted number in the README", () => {
    const folder = copy();
    const note = readFileSync(join(folder, README_FILE), "utf8");
    writeFileSync(join(folder, README_FILE), `${note}\n36709999999\n`);
    expect(folderProblems(folder)).toEqual(["unlisted long number"]);
  });

  it("fails on an unlisted number in a source property the workbook leaves out", () => {
    const folder = regenerated((source) =>
      source.replace('"date1904": false,', '"date1904": false,\n  "note": 36709999999,'),
    );
    expect(folderProblems(folder)).toEqual(["unlisted long number"]);
  });
});

describe("the Excel library", () => {
  const ALLOWED = [
    "scripts/spreadsheet-load/build-fixture.ts",
    "scripts/spreadsheet-load/test-workbook.ts",
    "scripts/spreadsheet-load/workbook-reader.ts",
    "tests/unit/spreadsheet-fixtures.test.ts",
  ];
  const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']xlsx(?:\/[^"']*)?["']/;
  const sources = ["app", "src", "scripts", "tests"].flatMap((folder) =>
    readdirSync(join(REPOSITORY_ROOT, folder), { recursive: true, encoding: "utf8" })
      .filter((name) => /\.[cm]?[jt]sx?$/.test(name))
      .map((name) => `${folder}/${name.replaceAll("\\", "/")}`),
  );
  const importers = sources.filter((path) =>
    IMPORT.test(readFileSync(join(REPOSITORY_ROOT, path), "utf8")),
  );

  it("is imported only by the load's reader, its test helpers and this guard, never by the app", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(importers).toContain("scripts/spreadsheet-load/workbook-reader.ts");
    expect(importers.filter((path) => !ALLOWED.includes(path))).toEqual([]);
  });
});
