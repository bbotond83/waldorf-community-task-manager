import { type ColumnId, HEADER_SEARCH_ROWS, ROW_LIMIT, TABS, type TabId } from "./layout.ts";
import { type LayoutProblem, REPORT_TABS, type RowProblem, type RunFailure } from "./report.ts";
import { comparisonForm } from "./tidy.ts";
import type { Cell, Merge, Sheet, SheetRow } from "./workbook-reader.ts";

/**
 * Checks the layout of the three read tabs as a whole (BR180.2, NFR1.6) and gives their data rows by column. It is part
 * of the pure planning step: it takes the reader's plain cells and uses no library.
 *
 * A cell merged down several rows of one column counts as filled in every row it covers. Whether a row is empty is
 * judged before that, on its own cells, so a merge never brings an empty row to life.
 */
export interface TableRow<Tab extends TabId = TabId> {
  /** The row number as the spreadsheet shows it. */
  readonly row: number;
  readonly cells: Partial<Record<ColumnId<Tab>, Cell>>;
}

export type Tables = { readonly [Tab in TabId]: readonly TableRow<Tab>[] };

export type LayoutResult =
  | { readonly ok: true; readonly tables: Tables }
  | {
      readonly ok: false;
      readonly failure: RunFailure;
      readonly problems: readonly (LayoutProblem | RowProblem)[];
    };

/** At most this many row numbers are listed for one merge that stops the run. */
const LISTED_MERGE_ROWS = 20;

const columnIds = (tab: TabId) => Object.keys(TABS[tab].columns) as ColumnId[];
const headerText = (tab: TabId, column: ColumnId) =>
  (TABS[tab].columns as Record<string, string>)[column]!;

interface Header {
  readonly row: number;
  /** The places, counted from 0, where each header stands in the header row. */
  readonly places: ReadonlyMap<ColumnId, readonly number[]>;
}

function headerIn(tab: TabId, row: SheetRow): Header {
  const texts = [...row.cells].map(
    ([place, cell]) => [place, comparisonForm(String(cell.value))] as const,
  );
  const places = new Map(
    columnIds(tab).flatMap((column) => {
      const wanted = comparisonForm(headerText(tab, column));
      const found = texts.filter(([, text]) => text === wanted).map(([place]) => place);
      return found.length === 0 ? [] : [[column, found] as const];
    }),
  );
  return { row: row.number, places };
}

/** The first of the top rows holding every header; otherwise the one holding the most, to say what is missing. */
function findHeader(tab: TabId, sheet: Sheet): Header {
  let best: Header = { row: 0, places: new Map() };
  for (const row of sheet.rows.slice(0, HEADER_SEARCH_ROWS)) {
    const header = headerIn(tab, row);
    if (header.places.size > best.places.size) best = header;
    if (best.places.size === columnIds(tab).length) break;
  }
  return best;
}

function headerProblems(tab: TabId, header: Header): LayoutProblem[] {
  return columnIds(tab).flatMap((column): LayoutProblem[] => {
    const count = header.places.get(column)?.length ?? 0;
    if (count === 1) return [];
    const reason = count === 0 ? "header_missing" : "header_repeated";
    return [{ kind: "layout", tab, column, reason }];
  });
}

/** Merges over more than one column that cover any row below the header. */
function wideMergeProblems(tab: TabId, sheet: Sheet, headerRow: number): RowProblem[] {
  const lastRow = sheet.rows.at(-1)?.number ?? 0;
  return sheet.merges
    .filter((merge) => merge.right > merge.left && merge.bottom > headerRow)
    .map((merge): RowProblem => {
      const first = Math.max(merge.top, headerRow + 1);
      const last = Math.max(first, Math.min(merge.bottom, lastRow, first + LISTED_MERGE_ROWS - 1));
      const rows = Array.from({ length: last - first + 1 }, (_, index) => first + index);
      return { kind: "rows", tab, rows, reason: "merge_spans_columns" };
    });
}

function tableRows(tab: TabId, sheet: Sheet, header: Header): TableRow[] {
  const own = new Map(sheet.rows.map((row) => [row.number, row.cells]));
  // A merge starting at or above the header row fills nothing.
  const downward: readonly Merge[] = sheet.merges.filter(
    (merge) => merge.top > header.row && merge.bottom > merge.top,
  );
  const places = columnIds(tab).map((column) => [column, header.places.get(column)![0]!] as const);
  return sheet.rows
    .filter((row) => row.number > header.row)
    .map((row): TableRow => {
      const cells: TableRow["cells"] = {};
      for (const [column, place] of places) {
        const merge = downward.find(
          ({ left, top, bottom }) => left === place && row.number > top && row.number <= bottom,
        );
        const cell = merge ? own.get(merge.top)?.get(place) : row.cells.get(place);
        if (cell !== undefined) cells[column] = cell;
      }
      return { row: row.number, cells };
    });
}

export function checkLayout(sheets: readonly Sheet[]): LayoutResult {
  const stop = (
    failure: RunFailure,
    problems: readonly (LayoutProblem | RowProblem)[],
  ): LayoutResult => ({ ok: false, failure, problems });

  const found = REPORT_TABS.map((tab) => {
    const name = comparisonForm(TABS[tab].name);
    const matching = sheets.filter((sheet) => comparisonForm(sheet.name) === name);
    const [sheet] = matching;
    if (matching.length !== 1 || sheet === undefined) {
      const reason = matching.length === 0 ? "tab_missing" : "tab_repeated";
      return { tab, problems: [{ kind: "layout", tab, reason } as const] };
    }
    const header = findHeader(tab, sheet);
    return { tab, sheet, header, problems: headerProblems(tab, header) };
  });
  const missing = found.flatMap(({ problems }) => problems);
  if (missing.length > 0) return stop("layout_invalid", missing);

  const present = found as readonly { tab: TabId; sheet: Sheet; header: Header }[];
  const tooLong = present
    .filter(({ sheet }) => sheet.rows.length > ROW_LIMIT)
    .map(({ tab }): LayoutProblem => ({ kind: "layout", tab, reason: "too_many_rows" }));
  if (tooLong.length > 0) return stop("too_many_rows", tooLong);

  const wide = present.flatMap(({ tab, sheet, header }) =>
    wideMergeProblems(tab, sheet, header.row),
  );
  if (wide.length > 0) return stop("layout_invalid", wide);

  const tables = Object.fromEntries(
    present.map(({ tab, sheet, header }) => [tab, tableRows(tab, sheet, header)]),
  ) as unknown as Tables;
  return { ok: true, tables };
}
