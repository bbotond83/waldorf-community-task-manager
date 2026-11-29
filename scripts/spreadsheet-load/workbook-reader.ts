import * as XLSX from "xlsx";
import { comparisonForm } from "./tidy.ts";

/**
 * Turns the wanted tabs of a workbook into plain cells (NFR1.6, NFR1.7, NFR6.1 to NFR6.3). This is the only part of a
 * run that uses the Excel library. Formula texts are not read and nothing is evaluated: a formula cell gives the result
 * the file stores. Links are not followed. No message of the library leaves this module.
 */
export interface Cell {
  readonly type: "text" | "number" | "boolean" | "error";
  readonly value: string | number | boolean;
  /** The text the sheet shows for the value, when the library can work it out. */
  readonly shown?: string;
  /** For a number shown as a full date: that calendar day, as YYYY-MM-DD. */
  readonly day?: string;
}

/** A row that has at least one value of its own, with its number as the spreadsheet shows it. */
export interface SheetRow {
  readonly number: number;
  /** By column, counted from 0. */
  readonly cells: ReadonlyMap<number, Cell>;
}

/** A merged block: rows as the spreadsheet numbers them, columns from 0, both ends included. */
export interface Merge {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface Sheet {
  readonly name: string;
  readonly rows: readonly SheetRow[];
  readonly merges: readonly Merge[];
}

export type WorkbookResult =
  | { readonly ok: true; readonly sheets: readonly Sheet[] }
  | { readonly ok: false; readonly failure: "workbook_unreadable" };

/** An .xlsx file is a ZIP archive. The library would read any other text as a table of comma-separated values. */
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/** Does a number format show a whole calendar day: a year, a month and a day of the month? */
function showsWholeDay(format: string): boolean {
  if (!XLSX.SSF.is_date(format)) return false;
  // Quoted texts, escaped characters and bracketed sections are not date parts.
  const parts = format
    .replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "")
    .split(";")[0]!
    .toLowerCase();
  return /y/.test(parts) && /m/.test(parts) && /(?<!d)d{1,2}(?!d)/.test(parts);
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/**
 * The calendar day of a stored date number, worked out from the number and the workbook's 1900 or 1904 setting and
 * never through the computer's local time. A number with a time of day, or Excel's made-up 29 February 1900, is not
 * one full day.
 */
function calendarDay(value: number, date1904: boolean): string | undefined {
  if (!Number.isInteger(value) || value < 1) return undefined;
  const parsed = XLSX.SSF.parse_date_code(value, { date1904 }) as
    { y: number; m: number; d: number } | null | undefined;
  if (!parsed || (!date1904 && value === 60)) return undefined;
  return `${pad(parsed.y, 4)}-${pad(parsed.m)}-${pad(parsed.d)}`;
}

/** One cell as plain data, or nothing for a cell with no value (white space alone is no value). */
function plainCell(cell: XLSX.CellObject, date1904: boolean): Cell | undefined {
  const shown = typeof cell.w === "string" ? { shown: cell.w } : {};
  const value = cell.v;
  if (cell.t === "e") return { type: "error", value: String(cell.w ?? value ?? ""), ...shown };
  if (typeof value === "string") {
    return value.trim() === "" ? undefined : { type: "text", value, ...shown };
  }
  if (typeof value === "boolean") return { type: "boolean", value, ...shown };
  if (typeof value !== "number") return undefined;
  const isDate = typeof cell.z === "string" && showsWholeDay(cell.z);
  const day = isDate ? calendarDay(value, date1904) : undefined;
  return { type: "number", value, ...shown, ...(day === undefined ? {} : { day }) };
}

function plainSheet(name: string, sheet: XLSX.WorkSheet, date1904: boolean): Sheet {
  const merges: Merge[] = (sheet["!merges"] ?? []).map(({ s, e }) => ({
    top: s.r + 1,
    bottom: e.r + 1,
    left: s.c,
    right: e.c,
  }));
  /** A place a merge hides: whatever the file keeps there is not a value of its own. */
  const covered = (row: number, column: number) =>
    merges.some(
      (merge) =>
        row >= merge.top &&
        row <= merge.bottom &&
        column >= merge.left &&
        column <= merge.right &&
        !(row === merge.top && column === merge.left),
    );
  const rows = new Map<number, Map<number, Cell>>();
  // Only the cells the file holds are visited, however large an area the sheet claims.
  for (const [address, raw] of Object.entries(sheet)) {
    if (address.startsWith("!")) continue;
    const { r, c } = XLSX.utils.decode_cell(address);
    const cell = plainCell(raw as XLSX.CellObject, date1904);
    if (cell === undefined || covered(r + 1, c)) continue;
    const row = rows.get(r + 1) ?? new Map<number, Cell>();
    row.set(c, cell);
    rows.set(r + 1, row);
  }
  return {
    name,
    merges,
    rows: [...rows].sort(([a], [b]) => a - b).map(([number, cells]) => ({ number, cells })),
  };
}

/** Reads only the tabs whose names are among the wanted ones, compared as in BR180.18. */
export function readWorkbook(data: Buffer, wanted: readonly string[]): WorkbookResult {
  const unreadable = { ok: false, failure: "workbook_unreadable" } as const;
  if (!data.subarray(0, ZIP_SIGNATURE.length).equals(ZIP_SIGNATURE)) return unreadable;
  try {
    const names = new Set(wanted.map(comparisonForm));
    const sheetNames = XLSX.read(data, { type: "buffer", bookSheets: true }).SheetNames;
    const read = sheetNames.filter((name) => names.has(comparisonForm(name)));
    if (read.length === 0) return { ok: true, sheets: [] };
    const book = XLSX.read(data, {
      type: "buffer",
      sheets: read,
      cellFormula: false,
      cellHTML: false,
      cellDates: false,
      // The number format of each cell, which tells a date from a number, and the text the sheet shows.
      cellNF: true,
      cellText: true,
    });
    const date1904 = Boolean(book.Workbook?.WBProps?.date1904);
    return {
      ok: true,
      sheets: read.map((name) => plainSheet(name, book.Sheets[name]!, date1904)),
    };
  } catch {
    return unreadable;
  }
}
