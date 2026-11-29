import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { checkLayout, type TableRow, type Tables } from "./layout-check.ts";
import { TABS } from "./layout.ts";
import { type Mapping, readMapping } from "./mapping-reader.ts";
import { planTodos, type TodoPlan } from "./planner-todos.ts";
import { todoKey } from "./source-keys.ts";
import { type Cell, readWorkbook, type Sheet } from "./workbook-reader.ts";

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

const fixtureMapping = () => (readMapping(fixture("mapping.json")) as { mapping: Mapping }).mapping;

const mapping = (change: Partial<Mapping> = {}): Mapping => ({
  familyByChildCell: [],
  parentCountByFamily: [],
  familyByParentRow: [],
  ownerByTopic: [{ topic: "Kert", ownerKind: "group", owner: "Kertész csoport" }],
  ownerByTodoRow: [],
  doneStatusPhrases: ["elkészült"],
  bookOwnerByCell: [],
  ...change,
});

type Values = Partial<Record<keyof TableRow<"todo">["cells"], string | Cell>>;

const todoRows = (...values: Values[]): TableRow<"todo">[] =>
  values.map((value, index) => ({
    row: index + 4,
    cells: Object.fromEntries(
      Object.entries(value).map(([column, one]) => [
        column,
        typeof one === "string" ? { type: "text", value: one } : one,
      ]),
    ),
  }));

const FAMILIES = new Map([
  ["kitalált málna család", "id-malna"],
  ["kitalált szeder család", "id-szeder"],
  ["kitalált dió család", "id-dio"],
  ["kitalált mogyoró család", "id-mogyoro"],
]);

const only = (values: Values, change: Partial<Mapping> = {}) => {
  const plan = planTodos(todoRows({ topic: "Kert", ...values }), mapping(change), new Map());
  assert.equal(plan.tasks.length, 1, JSON.stringify(plan));
  return plan.tasks[0]!;
};

const byRow = (plan: TodoPlan, row: number) => plan.tasks.find((task) => task.row === row)!;

describe("planning the to-do tasks", () => {
  it("plans the invented workbook's rows with their owners", () => {
    const plan = planTodos(fixtureTables().todo, fixtureMapping(), FAMILIES);
    assert.deepEqual(plan.refused, [
      { kind: "rows", tab: "todo", rows: [9, 10], reason: "duplicate_key_rows" },
    ]);
    assert.deepEqual(byRow(plan, 4).payload, {
      topic: "Kitalált kerítés - Lécek festése",
      description: "Lécek festése",
      materials: "festék, ecset",
      priority: 1,
      status: "done",
      done_date: "2026-04-18",
      owner_group_name: "Kitalált kertész csoport",
    });
    // A row override wins over the topic; what is not understood stays in the note, in order and labelled.
    assert.deepEqual(byRow(plan, 5).payload, {
      topic: "Kitalált kerítés - Kapu javítása",
      description: "Kapu javítása",
      note: [
        "Státusz: folyamatban",
        "Prio: sürgős",
        "Státusz (hol tartunk?): Az anyag megvan",
        "Egyéb megjegyzés: Árajánlat kell",
      ].join("\n"),
      status: "open",
      owner_family_id: "id-mogyoro",
    });
    // Identical rows are numbered.
    assert.equal(byRow(plan, 7).sourceKey, todoKey("Kitalált locsolás", "Tömlő cseréje", 1));
    assert.equal(byRow(plan, 8).sourceKey, todoKey("Kitalált locsolás", "Tömlő cseréje", 2));
    assert.deepEqual(byRow(plan, 7).payload, byRow(plan, 8).payload);
    // A date cell with a done phrase from the mapping file.
    assert.equal(byRow(plan, 13).payload.status, "done");
    assert.equal(byRow(plan, 13).payload.done_date, "2026-04-18");
    // Formula-like and SQL-like text is just text.
    assert.equal(
      byRow(plan, 14).payload.note,
      "Státusz (hol tartunk?): =SUM(A1:A9)\nEgyéb megjegyzés: '; drop table families; --",
    );
    // An owner with no entry, and a family that was not loaded: both still sent, without an owner.
    assert.equal(byRow(plan, 11).ownerProblem, "owner_not_mapped");
    assert.equal(byRow(plan, 15).ownerProblem, "owner_not_found");
    for (const row of [11, 15]) {
      assert.equal("owner_family_id" in byRow(plan, row).payload, false);
      assert.equal("owner_group_name" in byRow(plan, row).payload, false);
    }
    // A fourth priority and a day the calendar does not have.
    assert.deepEqual(byRow(plan, 16).payload, {
      topic: "Kitalált udvar - Szerszámos láda",
      description: "Szerszámos láda",
      note: "Prio: 4",
      status: "done",
      owner_family_id: "id-szeder",
    });
  });

  it("shortens a long topic at a word boundary and keys the task by the full cells", () => {
    const sheet = fixtureTables();
    const task = byRow(planTodos(sheet.todo, fixtureMapping(), FAMILIES), 6);
    const full = String(sheet.todo[2]!.cells.subtask!.value);
    assert.ok([...task.payload.topic].length <= 200);
    assert.ok([...task.payload.topic].length > 180);
    assert.ok(
      `Kitalált komposztáló - ${full.replaceAll("\n", " ")}`.startsWith(`${task.payload.topic} `),
    );
    assert.equal(task.payload.description, full);
    assert.ok(task.payload.description!.includes("\n"), "the description keeps its lines");
    assert.equal(task.sourceKey, todoKey("Kitalált komposztáló", full, 1));

    const word = "ő".repeat(300);
    assert.equal([...only({ topic: word }).payload.topic].length, 200);
    const exact = `${"a".repeat(99)} ${"b".repeat(100)}`;
    assert.equal(only({ topic: exact }).payload.topic, exact);
  });

  it("uses whichever of the two topic cells is filled and refuses a row with neither", () => {
    assert.equal(only({ subtask: undefined }).payload.topic, "Kert");
    const plan = planTodos(
      todoRows({ subtask: "Csak rész" }, { materials: "föld" }),
      mapping(),
      new Map(),
    );
    assert.equal(plan.tasks[0]!.payload.topic, "Csak rész");
    assert.equal(plan.tasks[0]!.ownerProblem, "owner_not_mapped");
    assert.deepEqual(plan.refused, [
      { kind: "rows", tab: "todo", rows: [5], field: "topic", reason: "empty" },
    ]);
  });

  it("takes done and the priority only from what it understands", () => {
    assert.equal(only({ status: " KÉSZ " }).payload.status, "done");
    assert.equal(only({ status: "Elkészült" }).payload.status, "done");
    assert.equal(only({ status: "Elkészült" }).payload.note, undefined);
    assert.equal(only({ status: "majdnem kész" }).payload.status, "open");
    assert.equal(only({ priority: " 2 " }).payload.priority, 2);
    assert.equal(only({ priority: { type: "number", value: 3, shown: "3" } }).payload.priority, 3);
    for (const priority of ["1.", "01", "0", { type: "number", value: 2.5 } as Cell]) {
      const task = only({ priority });
      assert.equal(task.payload.priority, undefined);
      assert.match(task.payload.note ?? "", /^Prio: /);
    }
  });

  it("takes a done date only from a done row with one unambiguous full day", () => {
    const done = (when: string | Cell) => only({ status: "kész", when }).payload.done_date;
    assert.equal(done("2026.04.18"), "2026-04-18");
    for (const written of ["2026. 04. 18.", "2026. 4. 18", "2026.4.18."]) {
      assert.equal(done(written), "2026-04-18", written);
    }
    assert.equal(done("2024.02.29."), "2024-02-29");
    assert.equal(done({ type: "number", value: 46130, day: "2026-04-18" }), "2026-04-18");
    for (const when of [
      "2026.02.29",
      "2026.13.01",
      "2026. 4. 31.",
      "2026 04 18",
      "26. 04. 18.",
      "2026.04.18-20",
      "2026.04.18. 2026.04.19.",
      "18.04.2026",
      "tavaly",
      { type: "number", value: 46130.5 } as Cell,
    ]) {
      assert.equal(done(when), undefined, String(typeof when === "string" ? when : when.value));
    }
    assert.equal(only({ when: "2026.04.18" }).payload.done_date, undefined, "an open row");
  });

  it("keeps a long note whole, so the load refuses it rather than anything being cut", () => {
    const long = "x".repeat(1200);
    assert.equal(only({ otherNote: long }).payload.note, `Egyéb megjegyzés: ${long}`);
  });

  it("refuses a row with a cell that cannot be read, naming the field", () => {
    const error: Cell = { type: "error", value: "#REF!" };
    const plan = planTodos(
      todoRows({ topic: "Kert", progressNote: error, otherNote: error, when: error }),
      mapping(),
      new Map(),
    );
    assert.deepEqual(plan.tasks, []);
    assert.deepEqual(
      plan.refused.map((problem) => [problem.field, problem.reason]),
      [
        ["done_date", "invalid"],
        ["note", "invalid"],
      ],
    );
  });

  it("counts different owners as different rows and gives sorted rows the same keys", () => {
    const rows = todoRows({ topic: "Kert", subtask: "Ásás" }, { topic: "Kert", subtask: "Ásás" });
    const split = planTodos(
      rows,
      mapping({
        ownerByTodoRow: [
          { row: 5, ownerKind: "family", owner: "Ismeretlen", tema: "Kert", reszfeladat: "Ásás" },
        ],
      }),
      new Map(),
    );
    assert.deepEqual(split.tasks, []);
    assert.equal(split.refused[0]!.reason, "duplicate_key_rows");

    const sheet = fixtureTables().todo;
    const reversed = [...sheet].reverse().map((entry, index) => ({ ...entry, row: index + 4 }));
    // The row override moves with its row.
    const moved = reversed.find((entry) => entry.cells.subtask?.value === "Kapu javítása")!;
    const base = fixtureMapping();
    const shifted = { ...base, ownerByTodoRow: [{ ...base.ownerByTodoRow[0]!, row: moved.row }] };
    const sent = (plan: TodoPlan) =>
      plan.tasks.map((task) => JSON.stringify([task.sourceKey, task.payload])).sort();
    assert.deepEqual(
      sent(planTodos(reversed, shifted, FAMILIES)),
      sent(planTodos(sheet, base, FAMILIES)),
    );
  });
});
