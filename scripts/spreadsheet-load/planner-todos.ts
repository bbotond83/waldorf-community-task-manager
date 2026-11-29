import type { TableRow } from "./layout-check.ts";
import { TABS } from "./layout.ts";
import type { Mapping } from "./mapping-reader.ts";
import type { FieldName, RowProblem } from "./report.ts";
import { numberRows, todoKey, type Unnumbered } from "./source-keys.ts";
import { cellText, comparisonForm, multiLine, optional, singleLine } from "./tidy.ts";
import type { Cell } from "./workbook-reader.ts";

/**
 * Plans the to-do tasks (BR180.8 to BR180.10, BR180.18). It is pure. A task's owner comes from the mapping file alone:
 * there is no default owner. A row whose owner is not mapped or not found is still sent, without one, so a task loaded
 * earlier answers "already loaded" and a new one is refused by the load.
 */
export interface TodoPayload {
  readonly topic: string;
  readonly description?: string;
  readonly materials?: string;
  readonly note?: string;
  readonly priority?: 1 | 2 | 3;
  readonly status: "open" | "done";
  readonly done_date?: string;
  readonly owner_group_name?: string;
  readonly owner_family_id?: string;
}

export type OwnerProblem = "owner_not_mapped" | "owner_not_found";

export interface TodoCandidate {
  readonly row: number;
  readonly sourceKey: string;
  readonly payload: TodoPayload;
  /** Why the payload names no owner, to be reported if the load refuses the task for it. */
  readonly ownerProblem?: OwnerProblem;
}

export interface TodoPlan {
  readonly tasks: readonly TodoCandidate[];
  readonly refused: readonly RowProblem[];
}

/** The family identifiers the family loads answered with, by the family's name in comparison form. */
export type FamilyIds = ReadonlyMap<string, string>;

const TOPIC_LIMIT = 200;
const DONE_STATUS = "kész";

type TodoColumn = keyof TableRow<"todo">["cells"];

/** Which report field a cell that cannot be read belongs to. */
const FIELD_OF: Record<TodoColumn, FieldName> = {
  topic: "topic",
  status: "status",
  priority: "priority",
  subtask: "description",
  materials: "materials",
  when: "done_date",
  progressNote: "note",
  otherNote: "note",
};

/** The topic of a task: the two cells joined by a dash, cut at a word boundary to the longest topic stored. */
function topicOf(tema: string, subtask: string): string {
  const whole = [tema, subtask].filter((part) => part !== "").join(" - ");
  const characters = [...whole];
  if (characters.length <= TOPIC_LIMIT) return whole;
  const kept = characters.slice(0, TOPIC_LIMIT + 1).join("");
  const boundary = kept.lastIndexOf(" ");
  // A single word longer than the limit has no boundary to cut at.
  return boundary > 0
    ? kept.slice(0, boundary).trimEnd()
    : characters.slice(0, TOPIC_LIMIT).join("");
}

function priorityOf(cell: Cell | undefined, text: string): 1 | 2 | 3 | undefined {
  const value = cell?.type === "number" ? String(cell.value) : singleLine(text);
  return value === "1" ? 1 : value === "2" ? 2 : value === "3" ? 3 : undefined;
}

/** One unambiguous full day: a date cell, or a text shaped year.month.day, with or without a closing dot. */
function fullDay(cell: Cell | undefined): string | undefined {
  if (cell === undefined) return undefined;
  if (cell.type !== "text") return cell.day;
  // Year, month, day, as Hungarians write it: spaces after the dots and one-digit months or days are fine.
  const parts = /^(\d{4})\. ?(\d{1,2})\. ?(\d{1,2})\.?$/.exec(singleLine(String(cell.value)));
  if (!parts) return undefined;
  const [, year, month, day] = parts;
  const iso = `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
  const date = new Date(`${iso}T00:00:00Z`);
  // A day the calendar does not have, such as 30 February, is not a date.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : undefined;
}

interface Owner {
  /** The owner part of the payload. */
  readonly sent: Pick<TodoPayload, "owner_group_name" | "owner_family_id">;
  /** The planned owner, so rows with different owners count as different even when neither is found. */
  readonly planned: string;
  readonly problem?: OwnerProblem;
}

function ownerOf(
  entry: { readonly ownerKind: "group" | "family"; readonly owner: string } | undefined,
  familyIds: FamilyIds,
): Owner {
  if (entry === undefined) return { sent: {}, planned: "none", problem: "owner_not_mapped" };
  const planned = `${entry.ownerKind}:${comparisonForm(entry.owner)}`;
  if (entry.ownerKind === "group") {
    return { sent: { owner_group_name: singleLine(entry.owner) }, planned };
  }
  const id = familyIds.get(comparisonForm(entry.owner));
  return id === undefined
    ? { sent: {}, planned, problem: "owner_not_found" }
    : { sent: { owner_family_id: id }, planned };
}

interface Draft extends Unnumbered {
  readonly tema: string;
  readonly subtask: string;
  readonly payload: TodoPayload;
  readonly ownerProblem?: OwnerProblem;
}

export function planTodos(
  rows: readonly TableRow<"todo">[],
  mapping: Mapping,
  familyIds: FamilyIds,
): TodoPlan {
  const donePhrases = new Set([DONE_STATUS, ...mapping.doneStatusPhrases].map(comparisonForm));
  const byRow = new Map(mapping.ownerByTodoRow.map((entry) => [entry.row, entry]));
  const byTopic = new Map(
    mapping.ownerByTopic.map((entry) => [comparisonForm(entry.topic), entry]),
  );
  const refused: RowProblem[] = [];
  const drafts: Draft[] = [];

  for (const { row, cells } of rows) {
    const refuse = (field: FieldName, reason: "invalid" | "empty") =>
      refused.push({ kind: "rows", tab: "todo", rows: [row], field, reason });
    const unreadable = (Object.keys(FIELD_OF) as TodoColumn[]).filter(
      (column) => cellText(cells[column]) === null,
    );
    if (unreadable.length > 0) {
      for (const field of new Set(unreadable.map((column) => FIELD_OF[column]))) {
        refuse(field, "invalid");
      }
      continue;
    }
    const text = (column: TodoColumn) => cellText(cells[column])!;
    const tema = singleLine(text("topic"));
    const subtask = multiLine(text("subtask"));
    const topic = topicOf(tema, singleLine(subtask));
    if (topic === "") {
      refuse("topic", "empty");
      continue;
    }

    const status = multiLine(text("status"));
    const done = donePhrases.has(comparisonForm(status));
    const priorityText = multiLine(text("priority"));
    const priority = priorityOf(cells.priority, priorityText);
    // What is not understood is kept in the note, each part under its column's header.
    const { columns } = TABS.todo;
    const note = [
      [columns.status, done ? "" : status],
      [columns.priority, priority === undefined ? priorityText : ""],
      [columns.progressNote, multiLine(text("progressNote"))],
      [columns.otherNote, multiLine(text("otherNote"))],
    ]
      .filter(([, value]) => value !== "")
      .map(([label, value]) => `${label}: ${value}`)
      .join("\n");
    const doneDate = done ? fullDay(cells.when) : undefined;
    // A row override wins over the topic's entry.
    const owner = ownerOf(
      byRow.get(row) ?? (tema === "" ? undefined : byTopic.get(comparisonForm(tema))),
      familyIds,
    );
    const values = {
      topic,
      ...defined("description", optional(subtask)),
      ...defined("materials", optional(multiLine(text("materials")))),
      ...defined("note", optional(note)),
      ...defined("priority", priority),
      status: done ? ("done" as const) : ("open" as const),
      ...defined("done_date", doneDate),
    };
    drafts.push({
      row,
      tema,
      subtask,
      shared: todoKey(tema, subtask, 0),
      loaded: JSON.stringify([values, owner.planned]),
      payload: { ...values, ...owner.sent },
      ...(owner.problem ? { ownerProblem: owner.problem } : {}),
    });
  }

  const { numbered, differing } = numberRows(drafts);
  for (const group of differing) {
    refused.push({ kind: "rows", tab: "todo", rows: group, reason: "duplicate_key_rows" });
  }
  return {
    refused,
    tasks: numbered.map(({ row, tema, subtask, n, payload, ownerProblem }) => ({
      row,
      // From the two full cells, never from the shortened topic.
      sourceKey: todoKey(tema, subtask, n),
      payload,
      ...(ownerProblem ? { ownerProblem } : {}),
    })),
  };
}

/** A property that is there only when it has a value. */
function defined<Key extends string, Value>(
  key: Key,
  value: Value | undefined,
): Partial<Record<Key, Value>> {
  return value === undefined ? {} : ({ [key]: value } as Record<Key, Value>);
}
