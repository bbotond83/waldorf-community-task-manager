import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { checkLayout, type TableRow, type Tables } from "./layout-check.ts";
import { TABS, type TabId } from "./layout.ts";
import { type Mapping, readMapping } from "./mapping-reader.ts";
import { FingerprintKey } from "../../src/data/family-fingerprint.ts";
import {
  type FamiliesResult,
  type FamilyPlan,
  planFamilies as planFamiliesWithKey,
} from "./planner-families.ts";
import { familyKey } from "./source-keys.ts";
import type { Cell, Sheet } from "./workbook-reader.ts";
import { readWorkbook } from "./workbook-reader.ts";

/** An invented fingerprint key for tests only; never a real one. */
const TEST_KEY = new FingerprintKey(Buffer.from("0123456789abcdef".repeat(4), "hex"));
const planFamilies = (tables: Tables, mapping: Mapping): FamiliesResult =>
  planFamiliesWithKey(tables, mapping, TEST_KEY);

const fixture = (name: string) =>
  readFileSync(new URL(`../../tests/fixtures/fictitious/${name}`, import.meta.url));

function fixtureTables(): Tables {
  const read = readWorkbook(
    fixture("workbook.xlsx"),
    Object.values(TABS).map((tab) => tab.name),
  );
  const layout = checkLayout((read as { sheets: readonly Sheet[] }).sheets);
  return (layout as { tables: Tables }).tables;
}

function fixtureMapping(): Mapping {
  return (readMapping(fixture("mapping.json")) as { mapping: Mapping }).mapping;
}

type Values = Record<string, string | undefined>;

function rows<Tab extends TabId>(first: number, ...values: Values[]): TableRow<Tab>[] {
  return values.map((value, index) => ({
    row: first + index,
    cells: Object.fromEntries(
      Object.entries(value).flatMap(([column, one]) =>
        one === undefined ? [] : [[column, { type: "text", value: one } satisfies Cell]],
      ),
    ),
  })) as TableRow<Tab>[];
}

const tables = (families: readonly TableRow<"families">[]): Tables => ({
  families,
  todo: [],
  books: [],
});

const mapping = (change: Partial<Mapping> = {}): Mapping => ({
  familyByChildCell: [{ childCell: "Gyerek", family: "Minta család" }],
  parentCountByFamily: [{ family: "Minta család", count: 1 }],
  familyByParentRow: [],
  ownerByTopic: [],
  ownerByTodoRow: [],
  doneStatusPhrases: [],
  bookOwnerByCell: [],
  ...change,
});

const parent = (change: Values = {}): Values => ({
  parentName: "Minta Szülő",
  childName: "Gyerek",
  email: "szulo@example.test",
  ...change,
});

function planned(result: FamiliesResult): readonly FamilyPlan[] {
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { families: readonly FamilyPlan[] }).families;
}

function stopped(result: FamiliesResult) {
  assert.equal(result.ok, false, JSON.stringify(result));
  return (result as Extract<FamiliesResult, { ok: false }>).problems;
}

const loadOf = (plan: FamilyPlan | undefined) => {
  assert.equal(plan?.kind, "load");
  return plan as Extract<FamilyPlan, { kind: "load" }>;
};

const refusalsOf = (plan: FamilyPlan | undefined) => {
  assert.equal(plan?.kind, "refused");
  return (plan as Extract<FamilyPlan, { kind: "refused" }>).problems.map((problem) =>
    [problem.field, problem.reason].filter(Boolean).join(" "),
  );
};

describe("planning the families", () => {
  it("builds the invented workbook's families from the mapping file", () => {
    const families = planned(planFamilies(fixtureTables(), fixtureMapping()));
    assert.deepEqual(
      families.map((family) => [family.key, family.rows, family.kind]),
      [
        ["kitalált málna család", [2, 3], "load"],
        ["kitalált szeder család", [4, 5], "load"],
        ["kitalált dió család", [7], "load"],
        ["kitalált mogyoró család", [8], "load"],
        ["kitalált áfonya család", [9, 10], "refused"],
      ],
    );
    const malna = loadOf(families[0]);
    assert.equal(malna.sourceKey, familyKey("Kitalált Málna család", TEST_KEY));
    assert.deepEqual(malna.payload, {
      display_name: "Kitalált Málna család",
      parents: [
        {
          display_name: "Kitalált Málna Anna",
          email: "kitalalt.malna.anna@example.test",
          phone: "+36 30 111 2222",
          residence: "Kitaláltfalva",
          occupation: "Kitalált asztalos",
          hobby: "Kertészkedés\nés olvasás",
          how_i_support: "Sütés az ünnepekre",
        },
        {
          display_name: "Kitalált Málna Béla",
          email: "kitalalt.malna.bela@example.test",
          phone: "06301234567",
          residence: "Kitaláltfalva",
        },
      ],
      children: [{ display_name: "Kitalált Bodza" }, { display_name: "Kitalált Pötty" }],
    });
    // One parent on two rows: counted once, each value filled on one row used.
    assert.deepEqual(loadOf(families[1]).payload.parents, [
      {
        display_name: "Kitalált Szeder Csilla",
        email: "kitalalt.szeder.csilla@example.test",
        phone: "06 30 123-4567",
        residence: "Mesevár",
        occupation: "Kitalált kertész",
      },
    ]);
    // Two rows of one parent that differ only in case.
    assert.deepEqual(refusalsOf(families[4]), ["parent_rows_conflict"]);
  });

  it("sends the same keys and payloads after the rows are sorted differently", () => {
    const sheet = fixtureTables();
    const reversed = [...sheet.families].reverse().map((entry, index) => ({
      ...entry,
      row: index + 2,
    }));
    const moved = reversed.find(
      (entry) => entry.cells.parentName?.value === "Kitalált Mogyoró Emma",
    )!;
    const base = fixtureMapping();
    const shifted: Mapping = {
      ...base,
      familyByParentRow: [{ ...base.familyByParentRow[0]!, row: moved.row }],
      ownerByTodoRow: [],
    };
    const loads = (result: FamiliesResult) =>
      planned(result)
        .flatMap((family) => (family.kind === "load" ? [[family.sourceKey, family.payload]] : []))
        .sort(([a], [b]) => String(a).localeCompare(String(b)));
    assert.deepEqual(
      loads(planFamilies({ ...sheet, families: reversed }, shifted)),
      loads(planFamilies(sheet, base)),
    );
  });

  it("stops the whole run on an unmapped row or an empty child cell, listing every such row", () => {
    const result = planFamilies(
      tables(
        rows(
          2,
          parent(),
          parent({ childName: "Idegen" }),
          parent({ childName: undefined, parentName: "Másik" }),
        ),
      ),
      mapping(),
    );
    assert.equal(!result.ok && result.failure, "mapping_incomplete");
    assert.deepEqual(stopped(result), [
      { kind: "rows", tab: "families", rows: [3, 4], reason: "family_not_mapped" },
    ]);
  });

  it("stops when a row override's row has shifted, is gone or holds other cells", () => {
    const override = (row: number, parentName: string, childCell: string) => ({
      row,
      family: "Minta család",
      parentName,
      childCell,
    });
    const sheet: Tables = {
      families: rows(2, parent(), parent({ childName: undefined, parentName: "Második" })),
      todo: rows(4, { topic: "Téma", subtask: "Rész" }),
      books: [],
    };
    const bad = mapping({
      familyByParentRow: [
        override(2, "Más Név", "Gyerek"),
        override(3, "második", ""),
        override(9, "Minta Szülő", "Gyerek"),
      ],
      ownerByTodoRow: [
        { row: 4, ownerKind: "group", owner: "Csoport", tema: "Téma", reszfeladat: "Más" },
        { row: 5, ownerKind: "group", owner: "Csoport", tema: "", reszfeladat: "" },
      ],
    });
    assert.deepEqual(stopped(planFamilies(sheet, bad)), [
      { kind: "rows", tab: "families", rows: [2, 9], reason: "mapping_row_mismatch" },
      { kind: "rows", tab: "todo", rows: [4, 5], reason: "mapping_row_mismatch" },
    ]);
  });

  it("stops on two families sharing a child cell until row overrides separate them", () => {
    const base = fixtureMapping();
    const problems = stopped(
      planFamilies(fixtureTables(), { ...base, familyByParentRow: [], ownerByTodoRow: [] }),
    );
    const mismatch = "family_parent_count_mismatch";
    assert.deepEqual(problems, [
      // The two families read as one with two parents.
      { kind: "rows", tab: "families", rows: [7, 8], reason: mismatch },
      // And the second one's stated count names a family no row maps to: told by position only.
      { kind: "mapping", table: "parentCountByFamily", position: 4, reason: mismatch },
    ]);
  });

  it("stops on a family with no stated count", () => {
    const problems = stopped(
      planFamilies(tables(rows(2, parent())), mapping({ parentCountByFamily: [] })),
    );
    assert.deepEqual(problems, [
      { kind: "rows", tab: "families", rows: [2], reason: "family_parent_count_mismatch" },
    ]);
  });

  it("sends one spelling of a name, the first in code point order, and splits the children", () => {
    const sheet = rows<"families">(
      2,
      parent({ childName: "Zsófi, Ádám és Bence" }),
      parent({ childName: "zsófi ÉS Évi", parentName: "MINTA szülő" }),
    );
    const [family] = planned(
      planFamilies(
        tables(sheet),
        mapping({
          familyByChildCell: [
            { childCell: "Zsófi, Ádám és Bence", family: "minta család" },
            { childCell: "zsófi és évi", family: "Minta  Család" },
          ],
        }),
      ),
    );
    const { payload } = loadOf(family);
    assert.equal(payload.display_name, "Minta Család");
    assert.deepEqual(
      payload.parents.map((one) => one.display_name),
      ["MINTA szülő"],
    );
    assert.deepEqual(
      payload.children.map((child) => child.display_name),
      ["Bence", "Zsófi", "Ádám", "Évi"],
    );
  });

  it("refuses a whole family for a bad value, two different values or too many people", () => {
    const [bad] = planned(
      planFamilies(
        tables([
          ...rows<"families">(2, parent()),
          {
            row: 3,
            cells: {
              parentName: { type: "text", value: "Másik" },
              childName: { type: "text", value: "Gyerek" },
              phone: { type: "number", value: 6301234567, shown: "6301234567" },
              hobby: { type: "error", value: "#REF!" },
            },
          },
        ]),
        mapping({ parentCountByFamily: [{ family: "Minta család", count: 2 }] }),
      ),
    );
    assert.deepEqual(bad?.rows, [2, 3]);
    assert.deepEqual(refusalsOf(bad), [
      "parents.phone phone_leading_digit_lost",
      "parents.hobby invalid",
    ]);

    const [conflict] = planned(
      planFamilies(
        tables(rows(2, parent({ residence: "Itt" }), parent({ residence: "Ott" }))),
        mapping(),
      ),
    );
    assert.deepEqual(refusalsOf(conflict), ["parent_rows_conflict"]);

    const many = Array.from({ length: 11 }, (_, index) =>
      parent({
        parentName: `Szülő ${index}`,
        childName: "Gyerek",
      }),
    );
    const children = Array.from({ length: 21 }, (_, index) => `Gyerek${index}`).join(", ");
    const [crowded] = planned(
      planFamilies(
        tables(rows(2, ...many, parent({ parentName: "Szülő 0", childName: children }))),
        mapping({
          familyByChildCell: [
            { childCell: "Gyerek", family: "Minta család" },
            { childCell: children, family: "Minta család" },
          ],
          parentCountByFamily: [{ family: "Minta család", count: 11 }],
        }),
      ),
    );
    assert.deepEqual(refusalsOf(crowded), ["parents too_many", "children.display_name too_many"]);
  });

  it("leaves a missing name or email for the load to refuse, naming the field", () => {
    const [family] = planned(
      planFamilies(tables(rows(2, parent({ email: undefined }))), mapping()),
    );
    assert.deepEqual(loadOf(family).payload.parents, [{ display_name: "Minta Szülő", email: "" }]);
  });
});
