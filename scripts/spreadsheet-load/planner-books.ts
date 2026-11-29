import type { TableRow } from "./layout-check.ts";
import type { Mapping } from "./mapping-reader.ts";
import type { FieldName, RowProblem } from "./report.ts";
import { bookKey, numberRows, type Unnumbered } from "./source-keys.ts";
import { cellText, comparisonForm, multiLine, optional, singleLine } from "./tidy.ts";

/**
 * Plans the books (BR180.11, BR180.18, BR180.19). It is pure, and works in two steps with the lookups between them,
 * because which rows are duplicates depends on every loaded value, the owner included:
 * 1. `planBookOwners` checks the rows and collects each distinct owner cell with the name to look up;
 * 2. the Loader looks the names up;
 * 3. `planBooks` resolves the owners, then numbers the rows and refuses differing duplicates.
 * A book owner is typed text only where the mapping file says so.
 */
export interface BookPayload {
  readonly title: string;
  readonly authors: string;
  readonly description?: string;
  readonly owner_parent_id?: string;
  readonly owner_name?: string;
}

export interface BookCandidate {
  readonly row: number;
  readonly sourceKey: string;
  readonly payload: BookPayload;
  /** The mapping file said to keep the owner cell as typed text. */
  readonly typedOwner: boolean;
}

export interface BookRow {
  readonly row: number;
  readonly title: string;
  readonly authors: string;
  readonly description: string;
  /** The owner cell, as one line. */
  readonly owner: string;
}

export interface OwnerRequest {
  /** The owner cell in comparison form. */
  readonly ownerKey: string;
  /** The parent's full name to look up, or null where nothing is looked up. */
  readonly name: string | null;
}

export interface BookOwnerPlan {
  readonly rows: readonly BookRow[];
  readonly refused: readonly RowProblem[];
  readonly owners: readonly OwnerRequest[];
}

export interface BookPlan {
  readonly books: readonly BookCandidate[];
  readonly refused: readonly RowProblem[];
}

/** A longer text is no parent's name, and the lookup would refuse the request. */
const NAME_LIMIT = 200;

const ownerEntries = (mapping: Mapping) =>
  new Map(mapping.bookOwnerByCell.map((entry) => [comparisonForm(entry.ownerCell), entry]));

export function planBookOwners(
  tableRows: readonly TableRow<"books">[],
  mapping: Mapping,
): BookOwnerPlan {
  const rows: BookRow[] = [];
  const refused: RowProblem[] = [];
  for (const { row, cells } of tableRows) {
    const title = cellText(cells.title);
    const authors = cellText(cells.authors);
    const description = cellText(cells.description);
    const owner = cellText(cells.owner);
    const checks: readonly [FieldName, string | null, boolean][] = [
      ["title", title, true],
      ["authors", authors, true],
      ["description", description, false],
      ["owner", owner, true],
    ];
    const problems = checks.flatMap(([field, value, required]): RowProblem[] => {
      const reason =
        value === null ? "invalid" : required && singleLine(value) === "" ? "empty" : undefined;
      return reason ? [{ kind: "rows", tab: "books", rows: [row], field, reason }] : [];
    });
    if (problems.length > 0) {
      refused.push(...problems);
      continue;
    }
    rows.push({
      row,
      title: singleLine(title!),
      authors: singleLine(authors!),
      description: multiLine(description!),
      owner: singleLine(owner!),
    });
  }

  const entries = ownerEntries(mapping);
  const owners = new Map<string, OwnerRequest>();
  for (const { owner } of rows) {
    const ownerKey = comparisonForm(owner);
    if (owners.has(ownerKey)) continue;
    const entry = entries.get(ownerKey);
    const name =
      entry === undefined ? owner : "parentName" in entry ? singleLine(entry.parentName) : null;
    owners.set(ownerKey, {
      ownerKey,
      name: name !== null && [...name].length > NAME_LIMIT ? null : name,
    });
  }
  return { rows, refused, owners: [...owners.values()] };
}

interface Draft extends Unnumbered {
  readonly title: string;
  readonly authors: string;
  readonly payload: BookPayload;
  readonly typedOwner: boolean;
}

/**
 * `parentIds` holds the one parent each owner cell resolved to, by the cell in comparison form; a cell that resolved to
 * none, or to several, is not in it.
 */
export function planBooks(
  plan: BookOwnerPlan,
  mapping: Mapping,
  parentIds: ReadonlyMap<string, string>,
): BookPlan {
  const entries = ownerEntries(mapping);
  const drafts = plan.rows.map((book): Draft => {
    const ownerKey = comparisonForm(book.owner);
    const entry = entries.get(ownerKey);
    const typedOwner = entry !== undefined && "keepAsText" in entry;
    const id = typedOwner ? undefined : parentIds.get(ownerKey);
    const description = optional(book.description);
    const values = {
      title: book.title,
      authors: book.authors,
      ...(description === undefined ? {} : { description }),
    };
    // A row with no owner is still sent without one, so an already loaded book answers "already loaded".
    const owner = typedOwner
      ? { owner_name: book.owner }
      : id === undefined
        ? {}
        : { owner_parent_id: id };
    return {
      row: book.row,
      title: book.title,
      authors: book.authors,
      shared: bookKey(book.title, book.authors, 0),
      loaded: JSON.stringify([values, owner, id === undefined ? ownerKey : ""]),
      payload: { ...values, ...owner },
      typedOwner,
    };
  });
  const { numbered, differing } = numberRows(drafts);
  return {
    books: numbered.map(({ row, title, authors, n, payload, typedOwner }) => ({
      row,
      sourceKey: bookKey(title, authors, n),
      payload,
      typedOwner,
    })),
    refused: [
      ...plan.refused,
      ...differing.map((rows): RowProblem => ({
        kind: "rows",
        tab: "books",
        rows,
        reason: "duplicate_key_rows",
      })),
    ],
  };
}
