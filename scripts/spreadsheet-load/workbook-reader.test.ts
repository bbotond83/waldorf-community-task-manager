import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type CellSpec, buildWorkbook, type SheetSpec } from "./test-workbook.ts";
import { type Cell, readWorkbook, type Sheet } from "./workbook-reader.ts";

const one = (rows: SheetSpec["rows"], merges?: readonly string[], date1904 = false) =>
  buildWorkbook({ date1904, sheets: [{ name: "Lap", rows, ...(merges ? { merges } : {}) }] });

function sheetOf(data: Buffer, wanted: readonly string[] = ["Lap"]): Sheet {
  const result = readWorkbook(data, wanted);
  assert.equal(result.ok, true);
  return (result as { sheets: readonly Sheet[] }).sheets[0]!;
}

const firstRow = (...cells: CellSpec[]) => {
  const row = sheetOf(one([cells])).rows[0]!;
  return cells.map((_, index) => row.cells.get(index));
};

const dayOf = (value: number, format: string, date1904 = false) =>
  sheetOf(one([[{ value, format }]], undefined, date1904)).rows[0]!.cells.get(0)!.day;

describe("the workbook reader", () => {
  it("passes text through unchanged, with accents, line breaks and formula-like text", () => {
    const text = "Árvíztűrő  tükörfúrógép\nmásodik sor ";
    const [accented, formulaLike, linkLike] = firstRow(text, "=SUM(A1:A9)", "http://example.test");
    assert.deepEqual([accented?.type, accented?.value], ["text", text]);
    assert.deepEqual([formulaLike?.type, formulaLike?.value], ["text", "=SUM(A1:A9)"]);
    assert.equal(linkLike?.value, "http://example.test");
  });

  it("evaluates no formula: a formula cell gives the result the file stores", () => {
    const [number, text] = firstRow(
      { formula: "40+2", value: 7 },
      { formula: 'CONCATENATE("a","b")', value: "tárolt" },
    );
    assert.deepEqual([number?.type, number?.value], ["number", 7]);
    assert.deepEqual([text?.type, text?.value], ["text", "tárolt"]);
    assert.equal(JSON.stringify([number, text]).includes("CONCATENATE"), false);
  });

  it("gives a number with the text the sheet shows: a kept zero, a lost zero and a scientific form", () => {
    const [kept, lost, scientific] = firstRow(
      { value: 6301234567, format: "00000000000" },
      6301234567,
      { value: 36301112222, format: "0.00E+00" },
    ) as Cell[];
    assert.equal(kept!.shown, "06301234567");
    assert.equal(lost!.shown, "6301234567");
    assert.match(scientific!.shown ?? "", /E\+/);
    assert.deepEqual(
      [kept!.day, lost!.day, scientific!.day],
      [undefined, undefined, undefined],
      "none of these is a date",
    );
  });

  it("works out a date cell's day under the 1900 and the 1904 setting", () => {
    assert.equal(dayOf(46130, "yyyy.mm.dd"), "2026-04-18");
    assert.equal(dayOf(46130 - 1462, "yyyy.mm.dd", true), "2026-04-18");
    assert.equal(dayOf(46130, "m/d/yy"), "2026-04-18");
    assert.equal(dayOf(46130, 'yyyy". "mmmm d.'), "2026-04-18");
  });

  it("gives no day to what is not one full calendar day", () => {
    assert.equal(dayOf(46130.5, "yyyy.mm.dd"), undefined, "a time of day");
    assert.equal(dayOf(0, "yyyy.mm.dd"), undefined, "no day at all");
    assert.equal(dayOf(60, "yyyy.mm.dd"), undefined, "the made-up 29 February 1900");
    assert.equal(dayOf(46130, "yyyy.mm"), undefined, "a month");
    assert.equal(dayOf(46130, "mmm d"), undefined, "a day without a year");
    assert.equal(dayOf(0.5, "h:mm"), undefined, "a time");
    assert.equal(dayOf(46130, '0 "yyyy.mm.dd"'), undefined, "a quoted text is no date part");
  });

  it("gives the same day in two time zones far apart", () => {
    const script = [
      `import { buildWorkbook } from "./test-workbook.ts";`,
      `import { readWorkbook } from "./workbook-reader.ts";`,
      `const data = (date1904, value) => buildWorkbook({ date1904, sheets: [{ name: "Lap", rows: [[{ value, format: "yyyy.mm.dd" }]] }] });`,
      `console.log([data(false, 46130), data(true, 44668)].map((file) => readWorkbook(file, ["Lap"]).sheets[0].rows[0].cells.get(0).day).join(" "));`,
    ].join("\n");
    const folder = fileURLToPath(new URL(".", import.meta.url));
    for (const zone of ["Pacific/Kiritimati", "America/Los_Angeles"]) {
      const output = execFileSync(
        process.execPath,
        ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script],
        { cwd: folder, env: { ...process.env, TZ: zone }, encoding: "utf8" },
      );
      assert.equal(output.trim(), "2026-04-18 2026-04-18", zone);
    }
  });

  it("reads the merged blocks and leaves out whatever a merge hides", () => {
    const sheet = sheetOf(
      one(
        [
          ["a", "közös", "x"],
          ["b", "rejtett", "y"],
          [null, "rejtett"],
        ],
        ["B1:B3"],
      ),
    );
    assert.deepEqual(sheet.merges, [{ top: 1, bottom: 3, left: 1, right: 1 }]);
    assert.deepEqual(
      sheet.rows.map((row) => [row.number, [...row.cells.values()].map((cell) => cell.value)]),
      [
        [1, ["a", "közös", "x"]],
        [2, ["b", "y"]],
      ],
    );
  });

  it("keeps the spreadsheet's row numbers and treats white space alone as nothing", () => {
    const sheet = sheetOf(one([[], ["a"], ["  ", "\n"], [], [false, 0]]));
    assert.deepEqual(
      sheet.rows.map((row) => row.number),
      [2, 5],
    );
    assert.deepEqual(
      [...sheet.rows[1]!.cells.values()].map((cell) => [cell.type, cell.value]),
      [
        ["boolean", false],
        ["number", 0],
      ],
    );
  });

  it("reads only the wanted tabs, found by name whatever their spacing and case", () => {
    const data = buildWorkbook({
      sheets: [
        { name: "Más lap", rows: [["nem kell"]] },
        { name: " KERT  terv", rows: [["kell"]] },
      ],
    });
    const result = readWorkbook(data, ["Kert terv"]);
    assert.deepEqual(result.ok && result.sheets.map((sheet) => sheet.name), [" KERT  terv"]);
    assert.equal(JSON.stringify(result).includes("nem kell"), false);
    const none = readWorkbook(data, ["Hiányzó"]);
    assert.deepEqual(none, { ok: true, sheets: [] });
  });

  it("gives one fixed code for a file that is not a readable workbook, and no library message", () => {
    const broken = one([["Kitalált Titok"]]).subarray(0, 200);
    for (const data of [
      Buffer.from("Kitalált Titok;adat\n1;2\n"),
      Buffer.alloc(0),
      Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0]),
      broken,
    ]) {
      assert.deepEqual(readWorkbook(data, ["Lap"]), { ok: false, failure: "workbook_unreadable" });
    }
  });
});
