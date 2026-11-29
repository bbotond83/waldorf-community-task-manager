import { z } from "zod";
import { scanKeys } from "./repeated-keys.ts";
import {
  MAPPING_TABLES,
  type MappingProblem,
  type MappingTable,
  type MappingTableName,
  type RunFailure,
} from "./report.ts";
import { comparisonForm } from "./tidy.ts";

/**
 * Checks the shape of the owner's mapping file (NFR1.8). The file's values and keys are private, so a bad entry is told
 * only as the table's fixed name and the entry's position, from 1 in written order. Messages of the JSON reader and of
 * the validator are dropped here.
 *
 * Every table is a list of entries, never an object keyed by cell text, so the written order is kept.
 */
const text = z.string().refine((value) => comparisonForm(value) !== "");
const rowNumber = z.int().min(1);
const ownerKind = z.enum(["group", "family"]);

const ENTRY_SHAPES = {
  familyByChildCell: z.strictObject({ childCell: text, family: text }),
  parentCountByFamily: z.strictObject({ family: text, count: z.int().min(1) }),
  familyByParentRow: z.strictObject({
    row: rowNumber,
    family: text,
    parentName: text,
    // The child cell expected on the row may be empty.
    childCell: z.string(),
  }),
  ownerByTopic: z.strictObject({ topic: text, ownerKind, owner: text }),
  ownerByTodoRow: z.strictObject({
    row: rowNumber,
    ownerKind,
    owner: text,
    tema: z.string(),
    reszfeladat: z.string(),
  }),
  doneStatusPhrases: text,
  bookOwnerByCell: z.union([
    z.strictObject({ ownerCell: text, parentName: text }),
    z.strictObject({ ownerCell: text, keepAsText: z.literal(true) }),
  ]),
} satisfies Record<MappingTable, z.ZodType>;

export type Mapping = {
  readonly [Table in MappingTable]: readonly z.infer<(typeof ENTRY_SHAPES)[Table]>[];
};

const REQUIRED_TABLES: readonly MappingTable[] = [
  "familyByChildCell",
  "parentCountByFamily",
  "ownerByTopic",
];

/** What makes two entries of a table speak about the same thing, compared as in BR180.18. */
const ENTRY_KEYS: { readonly [Table in MappingTable]: (entry: Mapping[Table][number]) => string } =
  {
    familyByChildCell: (entry) => comparisonForm(entry.childCell),
    parentCountByFamily: (entry) => comparisonForm(entry.family),
    familyByParentRow: (entry) => String(entry.row),
    ownerByTopic: (entry) => comparisonForm(entry.topic),
    ownerByTodoRow: (entry) => String(entry.row),
    doneStatusPhrases: (entry) => comparisonForm(entry),
    bookOwnerByCell: (entry) => comparisonForm(entry.ownerCell),
  };

export type MappingResult =
  | { readonly ok: true; readonly mapping: Mapping }
  | {
      readonly ok: false;
      readonly failure: RunFailure;
      readonly problems: readonly MappingProblem[];
    };

const refuse = (failure: RunFailure, problems: readonly MappingProblem[] = []): MappingResult => ({
  ok: false,
  failure,
  problems,
});

const tableName = (key: string): MappingTable | undefined =>
  MAPPING_TABLES.find((table) => table === key);

function repeatedKeyProblems(raw: string): MappingProblem[] {
  const found = scanKeys(raw).repeated.map(({ topKey, topOrdinal, entry }): MappingProblem => {
    const known = tableName(topKey);
    const table: MappingTableName = known ?? "top_level";
    // Under an unknown key only that key's place among the outermost keys is told.
    const position = known ? entry : topOrdinal;
    return {
      kind: "mapping",
      table,
      ...(position === undefined ? {} : { position }),
      reason: "mapping_repeated_key",
    };
  });
  return [...new Map(found.map((problem) => [JSON.stringify(problem), problem])).values()];
}

function shapeProblems(
  document: Record<string, unknown>,
  topKeys: readonly string[],
): MappingProblem[] {
  const problems: MappingProblem[] = topKeys.flatMap((key, index) =>
    tableName(key)
      ? []
      : [
          {
            kind: "mapping" as const,
            table: "top_level" as const,
            position: index + 1,
            reason: "mapping_unknown_key" as const,
          },
        ],
  );
  for (const table of MAPPING_TABLES) {
    if (!Object.hasOwn(document, table)) {
      if (REQUIRED_TABLES.includes(table)) {
        problems.push({ kind: "mapping", table, reason: "mapping_missing_table" });
      }
      continue;
    }
    const entries = document[table];
    if (!Array.isArray(entries)) {
      problems.push({ kind: "mapping", table, reason: "mapping_invalid" });
      continue;
    }
    entries.forEach((entry, index) => {
      if (!ENTRY_SHAPES[table].safeParse(entry).success) {
        problems.push({ kind: "mapping", table, position: index + 1, reason: "mapping_invalid" });
      }
    });
  }
  return problems;
}

/** Every entry whose key another entry of the same table also has, the first one included. */
function repeatedEntryProblems(mapping: Mapping): MappingProblem[] {
  return MAPPING_TABLES.flatMap((table) => {
    const keyOf = ENTRY_KEYS[table] as (entry: unknown) => string;
    const keys = (mapping[table] as readonly unknown[]).map(keyOf);
    return keys.flatMap((key, index): MappingProblem[] =>
      keys.indexOf(key) === keys.lastIndexOf(key)
        ? []
        : [{ kind: "mapping", table, position: index + 1, reason: "mapping_repeated_entry" }],
    );
  });
}

/** Reads the mapping file from the memory copy the file gate made. */
export function readMapping(data: Buffer): MappingResult {
  let raw: string;
  let document: unknown;
  try {
    raw = new TextDecoder("utf-8", { fatal: true }).decode(data);
    document = JSON.parse(raw);
  } catch {
    return refuse("mapping_unreadable");
  }
  if (typeof document !== "object" || document === null || Array.isArray(document)) {
    return refuse("mapping_invalid");
  }
  const repeated = repeatedKeyProblems(raw);
  if (repeated.length > 0) return refuse("mapping_repeated_key", repeated);

  const entries = document as Record<string, unknown>;
  const shape = shapeProblems(entries, scanKeys(raw).topKeys);
  if (shape.length > 0) return refuse("mapping_invalid", shape);

  // Every entry passed its strict shape, so the values are used as they were written.
  const mapping = Object.fromEntries(
    MAPPING_TABLES.map((table) => [table, entries[table] ?? []]),
  ) as unknown as Mapping;
  const doubled = repeatedEntryProblems(mapping);
  return doubled.length > 0 ? refuse("mapping_repeated_entry", doubled) : { ok: true, mapping };
}
