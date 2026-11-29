import * as XLSX from "xlsx";

/**
 * Builds a workbook from a plain description, for the fixture generator and the tests (BR180.17). A run of the load
 * never uses it. The same description always gives the same bytes.
 */
export type CellSpec =
  | string
  | number
  | boolean
  | null
  /** A number with a number format, such as a date or a phone number shown with a leading zero. */
  | { readonly value: number; readonly format?: string }
  /** A formula with the result the file stores for it. */
  | { readonly formula: string; readonly value: number | string };

export interface SheetSpec {
  readonly name: string;
  /** The rows from the first one; `null` or an empty list leaves a place empty. */
  readonly rows: readonly (readonly CellSpec[])[];
  /** Merged blocks, such as "B2:B3". */
  readonly merges?: readonly string[];
}

export interface WorkbookSpec {
  readonly date1904?: boolean;
  readonly sheets: readonly SheetSpec[];
}

function cellObject(spec: Exclude<CellSpec, null>): XLSX.CellObject {
  if (typeof spec === "string") return { t: "s", v: spec };
  if (typeof spec === "number") return { t: "n", v: spec };
  if (typeof spec === "boolean") return { t: "b", v: spec };
  if ("formula" in spec) {
    return { t: typeof spec.value === "number" ? "n" : "s", v: spec.value, f: spec.formula };
  }
  return { t: "n", v: spec.value, ...(spec.format ? { z: spec.format } : {}) };
}

function worksheet({ rows, merges }: SheetSpec): XLSX.WorkSheet {
  const sheet: XLSX.WorkSheet = {};
  let width = 1;
  rows.forEach((row, r) => {
    width = Math.max(width, row.length);
    row.forEach((spec, c) => {
      if (spec !== null) sheet[XLSX.utils.encode_cell({ r, c })] = cellObject(spec);
    });
  });
  sheet["!ref"] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(rows.length, 1) - 1, c: width - 1 },
  });
  if (merges) sheet["!merges"] = merges.map((range) => XLSX.utils.decode_range(range));
  return sheet;
}

export function buildWorkbook(spec: WorkbookSpec): Buffer {
  const book = XLSX.utils.book_new();
  for (const sheet of spec.sheets) {
    XLSX.utils.book_append_sheet(book, worksheet(sheet), sheet.name);
  }
  book.Workbook = { WBProps: { date1904: spec.date1904 ?? false } };
  return XLSX.write(book, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
}
