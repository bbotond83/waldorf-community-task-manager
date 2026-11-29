import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { checkLayout, type LayoutResult, type Tables } from "./layout-check.ts";
import { ROW_LIMIT, TABS, type TabId } from "./layout.ts";
import { formatReport } from "./reporter.ts";
import { stoppedReport } from "./report.ts";
import { buildWorkbook, type CellSpec, type SheetSpec } from "./test-workbook.ts";
import { readWorkbook, type Sheet } from "./workbook-reader.ts";

const TAB_NAMES = Object.values(TABS).map((tab) => tab.name);
const headers = (tab: TabId): string[] => Object.values(TABS[tab].columns);

/** The three read tabs with their headers in row 1 and nothing else, changed as a test asks. */
function sheets(change: Partial<Record<TabId, Partial<SheetSpec>>> = {}): SheetSpec[] {
  return (["families", "todo", "books"] as const).map((tab) => ({
    name: TABS[tab].name,
    rows: [headers(tab)],
    ...change[tab],
  }));
}

function check(specs: readonly SheetSpec[]): LayoutResult {
  const read = readWorkbook(buildWorkbook({ sheets: specs }), TAB_NAMES);
  assert.equal(read.ok, true);
  return checkLayout((read as { sheets: readonly Sheet[] }).sheets);
}

function tables(specs: readonly SheetSpec[]): Tables {
  const result = check(specs);
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { tables: Tables }).tables;
}

/** The output of a stopped layout, which also proves no cell value reaches it. */
function stopLines(specs: readonly SheetSpec[]): string[] {
  const result = check(specs);
  assert.equal(result.ok, false);
  const { failure, problems } = result as Extract<LayoutResult, { ok: false }>;
  // Between the three count lines and the run's result.
  return formatReport(stoppedReport(failure, problems)).slice(3, -2);
}

const values = (cells: object) =>
  Object.fromEntries(Object.entries(cells).map(([column, cell]) => [column, cell.value]));

const parentRow = (name: string | null, child: string | null, residence: string | null = null) => [
  name,
  child,
  null,
  null,
  residence,
];

describe("the layout check", () => {
  it("reads the invented workbook: every tab, its header by content and its data rows by column", () => {
    const data = readFileSync(
      new URL("../../tests/fixtures/fictitious/workbook.xlsx", import.meta.url),
    );
    const read = readWorkbook(data, TAB_NAMES);
    const result = checkLayout((read as { sheets: readonly Sheet[] }).sheets);
    assert.equal(result.ok, true);
    const found = (result as { tables: Tables }).tables;
    assert.deepEqual(
      found.families.map((row) => row.row),
      [2, 3, 4, 5, 7, 8, 9, 10],
    );
    assert.deepEqual(
      found.todo.map((row) => row.row),
      [4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16],
    );
    assert.deepEqual(
      found.books.map((row) => row.row),
      [3, 4, 5, 6, 7, 8, 9, 10, 11],
    );
    // The two parents share one merged child cell and one merged residence cell.
    assert.equal(found.families[1]!.cells.childName?.value, "Kitalált Pötty és Kitalált Bodza");
    assert.equal(found.families[1]!.cells.residence?.value, "Kitaláltfalva");
    // Columns that are not read are not passed on: who, cost, holder, due date and waiting list.
    assert.equal(JSON.stringify(found).includes("Kitalált Valaki"), false);
    assert.equal(JSON.stringify(found).includes("Kitalált Kölcsönző"), false);
    assert.equal(JSON.stringify(found).includes("Kitalált Váró"), false);
  });

  it("finds columns by header text in any order, spacing and case, below any title rows", () => {
    const [families, todo, books] = sheets();
    const found = tables([
      families!,
      todo!,
      {
        ...books!,
        rows: [
          ["Cím nélküli sor"],
          [],
          ["Egyéb", " KINEK a  könyve? ", "Író(k)", "Miről szól? (röviden)", "cím"],
          ["mellékes", "gazda", "szerző", "leírás", "könyv"],
        ],
      },
    ]);
    assert.deepEqual(
      found.books.map((row) => [row.row, values(row.cells)]),
      [[4, { title: "könyv", authors: "szerző", description: "leírás", owner: "gazda" }]],
    );
  });

  it("fills a downward merge into every row it covers, a merged residence too", () => {
    const found = tables(
      sheets({
        families: {
          rows: [
            headers("families"),
            parentRow("Egyik", "Közös gyerek", "Közös hely"),
            parentRow("Másik", null),
          ],
          merges: ["B2:B3", "E2:E3"],
        },
      }),
    );
    assert.deepEqual(
      found.families.map((row) => values(row.cells)),
      [
        { parentName: "Egyik", childName: "Közös gyerek", residence: "Közös hely" },
        { parentName: "Másik", childName: "Közös gyerek", residence: "Közös hely" },
      ],
    );
  });

  it("judges an empty row on its own cells, before a merge fills it", () => {
    const found = tables(
      sheets({
        families: {
          rows: [headers("families"), parentRow("Egyik", "Gyerek"), [], parentRow("Másik", null)],
          // A merge reaching over an empty row and far past the last one.
          merges: ["B2:B100000"],
        },
      }),
    );
    assert.deepEqual(
      found.families.map((row) => [row.row, row.cells.childName?.value]),
      [
        [2, "Gyerek"],
        [4, "Gyerek"],
      ],
    );
  });

  it("stops on a merge over more than one column below the header, naming only tab and rows", () => {
    const rows = [headers("todo"), ["Titkos téma"], ["Titkos téma"], ["Titkos téma"]];
    assert.deepEqual(stopLines(sheets({ todo: { rows, merges: ["B2:C3"] } })), [
      "todo rows 2, 3: merge_spans_columns",
    ]);
    // Over columns that are not read too, and in a single row.
    assert.deepEqual(stopLines(sheets({ todo: { rows, merges: ["Y4:Z4"] } })), [
      "todo rows 4: merge_spans_columns",
    ]);
    // A huge merge lists a few rows only.
    const tall = [headers("books"), ...Array.from({ length: 40 }, () => ["x", null, "y"])];
    const [line] = stopLines(sheets({ books: { rows: tall, merges: ["A2:B1000000"] } }));
    assert.equal(line!.split(",").length, 20);
    const result = check(sheets({ todo: { rows, merges: ["B2:C3"] } }));
    assert.equal(!result.ok && result.failure, "layout_invalid");
  });

  it("ignores merges at or above the header row", () => {
    const [families, todo, books] = sheets();
    const found = tables([
      families!,
      {
        ...todo!,
        rows: [
          [null, null, "Cím a lap tetején"],
          [],
          headers("todo"),
          [null, null, null, "egyik"],
          [null, null, null, "másik"],
        ],
        // Over two columns above the header, down one column from it, and over two columns on it.
        merges: ["C1:D2", "A3:A5", "K3:L3"],
      },
      books!,
    ]);
    // The header's own text is not carried down into the data rows.
    assert.deepEqual(
      found.todo.map((row) => [row.row, values(row.cells)]),
      [
        [4, { subtask: "egyik" }],
        [5, { subtask: "másik" }],
      ],
    );
  });

  it("names every missing or repeated tab and header, and nothing the file holds", () => {
    const [families, todo] = sheets();
    assert.deepEqual(stopLines([families!, { ...todo!, name: "Titkos lap" }]), [
      "layout todo: tab_missing",
      "layout books: tab_missing",
    ]);
    assert.deepEqual(stopLines([...sheets(), { name: "Könyvtár ", rows: [headers("books")] }]), [
      "layout books: tab_repeated",
    ]);
    const lines = stopLines(
      sheets({
        todo: { rows: [headers("todo").filter((header) => header !== "Prio")] },
        books: { rows: [["Cím", "Cím", "Író(k)", "Titkos oszlop", "Kinek a könyve?"]] },
      }),
    );
    assert.deepEqual(lines, [
      'layout todo column "Prio": header_missing',
      'layout books column "Cím": header_repeated',
      'layout books column "Miről szól? (röviden)": header_missing',
    ]);
  });

  it("names every column of a tab with no header row among its first rows", () => {
    const late = [...Array.from({ length: 25 }, () => ["kitöltő"]), headers("books")];
    const lines = stopLines(sheets({ books: { rows: late } }));
    assert.deepEqual(
      lines,
      headers("books").map((header) => `layout books column "${header}": header_missing`),
    );
  });

  it(`stops a read tab with more than ${ROW_LIMIT} non-empty rows, and takes exactly that many`, () => {
    const rows = (count: number): CellSpec[][] => [
      headers("books"),
      ...Array.from({ length: count - 1 }, (_, index) => [`könyv ${index}`]),
    ];
    assert.equal(tables(sheets({ books: { rows: rows(ROW_LIMIT) } })).books.length, ROW_LIMIT - 1);
    const over = sheets({ books: { rows: rows(ROW_LIMIT + 1) } });
    assert.deepEqual(stopLines(over), ["layout books: too_many_rows"]);
    const result = check(over);
    assert.equal(!result.ok && result.failure, "too_many_rows");
  });
});
