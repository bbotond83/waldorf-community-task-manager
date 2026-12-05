import { createHash } from "node:crypto";
import { familyFingerprint, type FingerprintKey } from "../../src/data/family-fingerprint.ts";
import { comparisonForm } from "./tidy.ts";

/**
 * The source keys the database remembers a loaded record by, built only from content (BR180.18, NFR5.1), so sorting or
 * inserting rows changes nothing. The format must not change after a load.
 */
function hash(parts: readonly string[]): string {
  return createHash("sha256")
    .update(JSON.stringify(parts.map(comparisonForm)), "utf8")
    .digest("hex");
}

/**
 * A family's key is the keyed fingerprint of its spreadsheet name (data safety U2, BR2.2), so the load record never holds
 * an unkeyed hash of a name and an anonymise-or-delete run can block the same name.
 */
export const familyKey = (familyName: string, key: FingerprintKey) =>
  `u15:family:${familyFingerprint(key, familyName)}`;
export const todoKey = (tema: string, subtask: string, n: number) =>
  `u15:todo:${hash([tema, subtask])}:${n}`;
export const bookKey = (title: string, authors: string, n: number) =>
  `u15:book:${hash([title, authors])}:${n}`;

/** Order by Unicode code point, which no computer setting changes. */
export function byCodePoint(a: string, b: string): number {
  const left = [...a];
  const right = [...b];
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const difference = left[index]!.codePointAt(0)! - right[index]!.codePointAt(0)!;
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

/** Of several spellings of one name, the one that is sent: the first in code point order. */
export const firstSpelling = (spellings: readonly string[]): string =>
  [...spellings].sort(byCodePoint)[0] ?? "";

/** The entries that share a value, in the order the values first appear. */
export function groupBy<T>(entries: readonly T[], keyOf: (entry: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return groups;
}

/** A to-do or book row waiting for its number among the rows that share its key cells. */
export interface Unnumbered {
  readonly row: number;
  /** The source key without its number. */
  readonly shared: string;
  /** Every other value the row would load, its owner included, as one text. */
  readonly loaded: string;
}

/**
 * Rows that share a key and are identical in every other loaded value are numbered 1, 2, 3; they are interchangeable.
 * Rows that share a key but differ are all refused, because their numbers would depend on their order.
 */
export function numberRows<T extends Unnumbered>(
  rows: readonly T[],
): { numbered: (T & { readonly n: number })[]; differing: number[][] } {
  const numbered: (T & { n: number })[] = [];
  const differing: number[][] = [];
  for (const group of groupBy(rows, (entry) => entry.shared).values()) {
    if (new Set(group.map((entry) => entry.loaded)).size > 1) {
      differing.push(group.map((entry) => entry.row));
      continue;
    }
    group.forEach((entry, index) => numbered.push({ ...entry, n: index + 1 }));
  }
  return { numbered: numbered.sort((a, b) => a.row - b.row), differing };
}
