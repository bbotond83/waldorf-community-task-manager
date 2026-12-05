import type { FingerprintKey } from "../../src/data/family-fingerprint.ts";
import type { TableRow, Tables } from "./layout-check.ts";
import type { Mapping } from "./mapping-reader.ts";
import type { FieldName, MappingProblem, RowProblem, RowReason } from "./report.ts";
import { byCodePoint, familyKey, firstSpelling, groupBy } from "./source-keys.ts";
import {
  cellKey,
  cellPhone,
  cellText,
  comparisonForm,
  multiLine,
  optional,
  singleLine,
  tidyEmail,
} from "./tidy.ts";

/**
 * Plans the families (BR180.4 to BR180.7, BR180.18). It is pure: it takes the checked tables and mapping and gives the
 * families to load, or the reasons the whole run must write nothing. Every parent row is mapped, every row override
 * (parent and to-do) is checked against its row and every family against its stated parent count before anything is
 * sent.
 */
export interface ParentPayload {
  readonly display_name: string;
  readonly email: string;
  readonly phone?: string;
  readonly residence?: string;
  readonly occupation?: string;
  readonly hobby?: string;
  readonly how_i_support?: string;
}

export interface FamilyPayload {
  readonly display_name: string;
  readonly parents: readonly ParentPayload[];
  readonly children: readonly { readonly display_name: string }[];
}

export type FamilyPlan = {
  /** The family's name in comparison form: how a to-do owner finds it. */
  readonly key: string;
  readonly rows: readonly number[];
} & (
  | { readonly kind: "load"; readonly sourceKey: string; readonly payload: FamilyPayload }
  | { readonly kind: "refused"; readonly problems: readonly RowProblem[] }
);

export type FamiliesResult =
  | { readonly ok: true; readonly families: readonly FamilyPlan[] }
  | {
      readonly ok: false;
      readonly failure: "mapping_incomplete";
      readonly problems: readonly (RowProblem | MappingProblem)[];
    };

const MAX_PARENTS = 10;
const MAX_CHILDREN = 20;

type ParentRow = TableRow<"families">;

interface MappedRow {
  readonly row: ParentRow;
  /** The family name as the mapping entry spells it. */
  readonly family: string;
}

function rowProblem(
  tab: "families" | "todo",
  rows: readonly number[],
  reason: RowReason,
): RowProblem[] {
  return rows.length === 0 ? [] : [{ kind: "rows", tab, rows, reason }];
}

/** A row override is tied to what its row holds, so a moved row cannot carry it to another record (BR180.4). */
function overrideProblems(tables: Tables, mapping: Mapping): RowProblem[] {
  const parentRows = new Map(tables.families.map((entry) => [entry.row, entry.cells]));
  const todoRows = new Map(tables.todo.map((entry) => [entry.row, entry.cells]));
  const parents = mapping.familyByParentRow
    .filter((entry) => {
      const cells = parentRows.get(entry.row);
      return !(
        cells &&
        cellKey(cells.parentName) === comparisonForm(entry.parentName) &&
        cellKey(cells.childName) === comparisonForm(entry.childCell)
      );
    })
    .map((entry) => entry.row);
  const todo = mapping.ownerByTodoRow
    .filter((entry) => {
      const cells = todoRows.get(entry.row);
      return !(
        cells &&
        cellKey(cells.topic) === comparisonForm(entry.tema) &&
        cellKey(cells.subtask) === comparisonForm(entry.reszfeladat)
      );
    })
    .map((entry) => entry.row);
  return [
    ...rowProblem("families", parents, "mapping_row_mismatch"),
    ...rowProblem("todo", todo, "mapping_row_mismatch"),
  ];
}

/** Each parent row's family: a row override wins, otherwise the child cell is looked up. */
function mapRows(tables: Tables, mapping: Mapping) {
  const byRow = new Map(mapping.familyByParentRow.map((entry) => [entry.row, entry.family]));
  const byChild = new Map(
    mapping.familyByChildCell.map((entry) => [comparisonForm(entry.childCell), entry.family]),
  );
  const mapped: MappedRow[] = [];
  const unmapped: number[] = [];
  for (const row of tables.families) {
    const child = cellKey(row.cells.childName);
    // An empty child cell needs a row override; no name is ever derived from a person's name.
    const family = byRow.get(row.row) ?? (child === "" ? undefined : byChild.get(child));
    if (family === undefined) unmapped.push(row.row);
    else mapped.push({ row, family });
  }
  return { mapped, unmapped };
}

/** One person's rows: those with the same name and email, such as one row for each child. */
const personKey = ({ row }: MappedRow) =>
  JSON.stringify([cellKey(row.cells.parentName), cellKey(row.cells.email)]);

/** The stated parent counts must match the rows exactly, in both directions (BR180.4). */
function countProblems(
  families: ReadonlyMap<string, readonly MappedRow[]>,
  mapping: Mapping,
): (RowProblem | MappingProblem)[] {
  const reason = "family_parent_count_mismatch";
  const stated = new Map(
    mapping.parentCountByFamily.map((entry) => [comparisonForm(entry.family), entry.count]),
  );
  const wrong = [...families].flatMap(([key, rows]) =>
    stated.get(key) === new Set(rows.map(personKey)).size
      ? []
      : rowProblem(
          "families",
          rows.map(({ row }) => row.row),
          reason,
        ),
  );
  const unused = mapping.parentCountByFamily.flatMap((entry, index): MappingProblem[] =>
    families.has(comparisonForm(entry.family))
      ? []
      : [{ kind: "mapping", table: "parentCountByFamily", position: index + 1, reason }],
  );
  return [...wrong, ...unused];
}

interface Refusal {
  readonly field: FieldName;
  readonly reason: RowReason;
}

type DetailField = "phone" | "residence" | "occupation" | "hobby" | "how_i_support";

interface Person {
  readonly payload: ParentPayload;
  readonly refusals: readonly Refusal[];
  readonly conflict: boolean;
}

/** The values one parent's rows would send for one field, each as it would be sent. */
function sentValues(
  rows: readonly ParentRow[],
  column: keyof ParentRow["cells"],
  field: FieldName,
  tidy: (text: string) => string,
  refusals: Refusal[],
): string[] {
  return rows.flatMap((row) => {
    const text = cellText(row.cells[column]);
    if (text === null) {
      refusals.push({ field, reason: "invalid" });
      return [];
    }
    const sent = tidy(text);
    return sent === "" ? [] : [sent];
  });
}

/** Merges one parent's rows: a value filled on only one of them is used; two different values refuse the family. */
function person(rows: readonly ParentRow[]): Person {
  const refusals: Refusal[] = [];
  const names = sentValues(rows, "parentName", "parents.display_name", singleLine, refusals);
  const emails = sentValues(rows, "email", "parents.email", tidyEmail, refusals);
  const phones = rows.flatMap((row) => {
    const result = cellPhone(row.cells.phone);
    if (!result.ok) {
      refusals.push({ field: "parents.phone", reason: result.reason });
      return [];
    }
    return result.phone === "" ? [] : [result.phone];
  });
  const details: readonly [DetailField, readonly string[]][] = [
    ["phone", phones],
    ["residence", sentValues(rows, "residence", "parents.residence", singleLine, refusals)],
    ["occupation", sentValues(rows, "occupation", "parents.occupation", singleLine, refusals)],
    ["hobby", sentValues(rows, "hobby", "parents.hobby", multiLine, refusals)],
    ["how_i_support", sentValues(rows, "support", "parents.how_i_support", multiLine, refusals)],
  ];
  const filled = Object.fromEntries(
    details.flatMap(([field, values]) => {
      const value = optional(values[0] ?? "");
      return value === undefined ? [] : [[field, value]];
    }),
  );
  return {
    // Name and email are one person by their comparison forms; where spellings differ, the first is sent.
    payload: { display_name: firstSpelling(names), email: firstSpelling(emails), ...filled },
    refusals,
    conflict: details.some(([, values]) => new Set(values).size > 1),
  };
}

/** A child cell may name several children, separated by commas or the word "és" (BR180.5). */
const BETWEEN_CHILDREN = /,|(?<!\S)és(?!\S)/giu;

function childNames(rows: readonly ParentRow[], refusals: Refusal[]): string[] {
  const names = sentValues(rows, "childName", "children.display_name", multiLine, refusals)
    .flatMap((cell) => cell.normalize("NFC").split(BETWEEN_CHILDREN))
    .map(singleLine)
    .filter((name) => name !== "");
  return [...groupBy(names, comparisonForm)]
    .sort(([a], [b]) => byCodePoint(a, b))
    .map(([, spellings]) => firstSpelling(spellings));
}

const byEmailThenName = (a: ParentPayload, b: ParentPayload) =>
  byCodePoint(comparisonForm(a.email), comparisonForm(b.email)) ||
  byCodePoint(comparisonForm(a.display_name), comparisonForm(b.display_name));

/** One family, whole or not at all (BR180.6): any bad parent refuses it, with all its rows. */
function planFamily(
  key: string,
  mapped: readonly MappedRow[],
  fingerprintKey: FingerprintKey,
): FamilyPlan {
  const rows = mapped.map(({ row }) => row.row);
  const name = firstSpelling(mapped.map(({ family }) => singleLine(family)));
  const people = [...groupBy(mapped, personKey).values()].map((own) =>
    person(own.map(({ row }) => row)),
  );
  const refusals: Refusal[] = people.flatMap((one) => one.refusals);
  const children = childNames(
    mapped.map(({ row }) => row),
    refusals,
  );
  if (people.length > MAX_PARENTS) refusals.push({ field: "parents", reason: "too_many" });
  if (children.length > MAX_CHILDREN) {
    refusals.push({ field: "children.display_name", reason: "too_many" });
  }
  const problems: RowProblem[] = [
    ...new Map(refusals.map((one) => [`${one.field} ${one.reason}`, one])).values(),
  ].map(({ field, reason }) => ({ kind: "rows", tab: "families", rows, field, reason }));
  if (people.some((one) => one.conflict)) {
    problems.push({ kind: "rows", tab: "families", rows, reason: "parent_rows_conflict" });
  }
  if (problems.length > 0) return { key, rows, kind: "refused", problems };
  return {
    key,
    rows,
    kind: "load",
    sourceKey: familyKey(name, fingerprintKey),
    payload: {
      display_name: name,
      parents: people.map((one) => one.payload).sort(byEmailThenName),
      children: children.map((child) => ({ display_name: child })),
    },
  };
}

export function planFamilies(
  tables: Tables,
  mapping: Mapping,
  fingerprintKey: FingerprintKey,
): FamiliesResult {
  const stop = (problems: readonly (RowProblem | MappingProblem)[]): FamiliesResult => ({
    ok: false,
    failure: "mapping_incomplete",
    problems,
  });
  const mismatched = overrideProblems(tables, mapping);
  const { mapped, unmapped } = mapRows(tables, mapping);
  const unfinished = [...mismatched, ...rowProblem("families", unmapped, "family_not_mapped")];
  // Counts mean something only once every row has its family.
  if (unfinished.length > 0) return stop(unfinished);
  const families = groupBy(mapped, ({ family }) => comparisonForm(family));
  const counts = countProblems(families, mapping);
  if (counts.length > 0) return stop(counts);
  return {
    ok: true,
    families: [...families].map(([key, rows]) => planFamily(key, rows, fingerprintKey)),
  };
}
