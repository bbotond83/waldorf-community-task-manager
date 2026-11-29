import type { Cell } from "./workbook-reader.ts";

/** How cell and mapping values are tidied (BR180.18). */

/**
 * The form two texts are compared in: Unicode NFC, every run of white space (line breaks too) as one space, trimmed,
 * lowercased with the Hungarian locale. Accents are kept. The database's `migration_comparison_name` does the same.
 */
export function comparisonForm(value: string): string {
  return singleLine(value).toLocaleLowerCase("hu-HU");
}

/** A sent single-line value: Unicode NFC, every run of white space as one space, trimmed. */
export function singleLine(value: string): string {
  return value.normalize("NFC").replace(/\s+/gu, " ").trim();
}

/** A sent multi-line value: Unicode NFC, trimmed, its line breaks kept and written as a single line feed. */
export function multiLine(value: string): string {
  return value.normalize("NFC").replace(/\r\n?/g, "\n").trim();
}

export const tidyEmail = (value: string) => singleLine(value).toLowerCase();

/** The common separators of a phone number (slash, dot, brackets, non-breaking space) become one space. */
export function tidyPhone(value: string): string {
  return singleLine(value.replace(/[/.()[\]]/g, " "));
}

/** An empty optional value is left out of what is sent. */
export const optional = (value: string): string | undefined => (value === "" ? undefined : value);

/**
 * The text of a cell in a text column: its text, or what the sheet shows for a number. Nothing in the cell is an empty
 * text; an error cell has no usable text.
 */
export function cellText(cell: Cell | undefined): string | null {
  if (cell === undefined) return "";
  if (cell.type === "error") return null;
  if (cell.type === "text") return String(cell.value);
  return cell.shown ?? cell.day ?? String(cell.value);
}

/** The comparison form of a cell, empty for no cell or an error cell. */
export const cellKey = (cell: Cell | undefined) => comparisonForm(cellText(cell) ?? "");

export type PhoneResult =
  | { readonly ok: true; readonly phone: string }
  | { readonly ok: false; readonly reason: "invalid" | "phone_leading_digit_lost" };

/** A number cell is a usable phone number only if the sheet still shows how it starts: with a zero or a plus. */
const SHOWN_PHONE = /^[0+][0-9 ()./-]*$/;
/** The most digits an international phone number can have. */
const PHONE_DIGITS = 15;

/** The phone number of a cell (BR180.6, NFR6.2). The database checks the characters and the length. */
export function cellPhone(cell: Cell | undefined): PhoneResult {
  const invalid = { ok: false, reason: "invalid" } as const;
  if (cell?.type === "number" && !SHOWN_PHONE.test(cell.shown ?? "")) {
    return { ok: false, reason: "phone_leading_digit_lost" };
  }
  if (cell?.type === "boolean") return invalid;
  const text = cellText(cell);
  if (text === null) return invalid;
  const phone = tidyPhone(text);
  // Two numbers in one cell: a second plus, or more digits than one number has.
  if (phone.indexOf("+", 1) >= 0 || phone.replace(/\D/g, "").length > PHONE_DIGITS) return invalid;
  return { ok: true, phone };
}
