import { TABS } from "./layout.ts";
import {
  FIELD_NAMES,
  LAYOUT_REASONS,
  type LayoutProblem,
  MAPPING_REASONS,
  MAPPING_TABLE_NAMES,
  type MappingProblem,
  type Problem,
  RECORD_STATES,
  REPORT_TABS,
  ROW_REASONS,
  type RowProblem,
  RUN_FAILURES,
  type RunReport,
} from "./report.ts";

/** The only code of the load that writes output (BR180.14, NFR1.1, NFR4.2, NFR4.3). */

/** Where a line of output goes. */
export type Write = (line: string) => void;

/** A second guard behind the types: a text that is not on its fixed list is never printed. */
function fixed<T extends string>(list: readonly T[], value: T): string {
  return list.includes(value) ? value : "unknown_code";
}

function number(value: number): string {
  return Number.isSafeInteger(value) && value >= 0 ? String(value) : "unknown_number";
}

const ascending = (rows: readonly number[]) => [...rows].sort((a, b) => a - b);
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function compareRowProblems(a: RowProblem, b: RowProblem): number {
  return (
    REPORT_TABS.indexOf(a.tab) - REPORT_TABS.indexOf(b.tab) ||
    (ascending(a.rows)[0] ?? 0) - (ascending(b.rows)[0] ?? 0) ||
    compareText(a.field ?? "", b.field ?? "") ||
    compareText(a.reason, b.reason)
  );
}

function compareMappingProblems(a: MappingProblem, b: MappingProblem): number {
  return (
    MAPPING_TABLE_NAMES.indexOf(a.table) - MAPPING_TABLE_NAMES.indexOf(b.table) ||
    (a.position ?? 0) - (b.position ?? 0) ||
    compareText(a.reason, b.reason)
  );
}

const rowList = (rows: readonly number[]) => ascending(rows).map(number).join(", ");

function mappingLine(problem: MappingProblem): string {
  const table = fixed(MAPPING_TABLE_NAMES, problem.table);
  const position =
    problem.position === undefined ? "" : `, mapping file position ${number(problem.position)}`;
  return `mapping file table ${table}${position}: ${fixed(MAPPING_REASONS, problem.reason)}`;
}

/**
 * Fixed Hungarian explanations of some row reasons, for the owner (data safety U2, BR2.4). They name no family, person or
 * address.
 */
const ROW_REASON_TEXTS: Partial<Record<(typeof ROW_REASONS)[number], string>> = {
  family_blocked:
    "egy korábbi eltávolítás letiltotta ennek a családnak az újbóli betöltését; ha mégis kell, vegye fel kézzel",
};

function rowLine(problem: RowProblem): string {
  const field = problem.field === undefined ? "" : ` ${fixed(FIELD_NAMES, problem.field)}:`;
  const reason = fixed(ROW_REASONS, problem.reason);
  const explained = ROW_REASON_TEXTS[problem.reason];
  return `${fixed(REPORT_TABS, problem.tab)} rows ${rowList(problem.rows)}:${field} ${reason}${explained === undefined ? "" : ` (${explained})`}`;
}

/** A column's place in its tab's fixed list; a tab's own problem comes before its columns'. */
function columnPlace({ tab, column }: LayoutProblem): number {
  const columns = Object.keys(TABS[tab]?.columns ?? {});
  return column === undefined ? -1 : columns.indexOf(column);
}

function compareLayoutProblems(a: LayoutProblem, b: LayoutProblem): number {
  return (
    REPORT_TABS.indexOf(a.tab) - REPORT_TABS.indexOf(b.tab) ||
    columnPlace(a) - columnPlace(b) ||
    compareText(a.reason, b.reason)
  );
}

/** The fixed header text of a column, from the layout's own list. */
function headerText({ tab, column }: LayoutProblem): string {
  const columns: Record<string, string> = REPORT_TABS.includes(tab) ? TABS[tab].columns : {};
  return column !== undefined && Object.hasOwn(columns, column)
    ? `"${columns[column]}"`
    : "unknown_code";
}

function layoutLine(problem: LayoutProblem): string {
  const column = problem.column === undefined ? "" : ` column ${headerText(problem)}`;
  return `layout ${fixed(REPORT_TABS, problem.tab)}${column}: ${fixed(LAYOUT_REASONS, problem.reason)}`;
}

function problemLines(problems: readonly Problem[]): string[] {
  return [
    ...problems
      .filter((problem) => problem.kind === "layout")
      .sort(compareLayoutProblems)
      .map(layoutLine),
    ...problems
      .filter((problem) => problem.kind === "mapping")
      .sort(compareMappingProblems)
      .map(mappingLine),
    ...problems
      .filter((problem) => problem.kind === "rows")
      .sort(compareRowProblems)
      .map(rowLine),
  ];
}

/** The report as lines, in a stable order: counts, problems by tab and row, information, then the run's result. */
export function formatReport(report: RunReport): string[] {
  const counts = REPORT_TABS.map((tab) => {
    const c = report.counts[tab];
    return `${tab}: read ${number(c.read)}, loaded ${number(c.loaded)}, already loaded ${number(c.alreadyLoaded)}, changed and not updated ${number(c.changed)}, refused ${number(c.refused)}`;
  });
  const typed =
    report.typedOwnerRows.length === 0
      ? []
      : [
          `information: book owners kept as typed text ${number(report.typedOwnerRows.length)}, books rows ${rowList(report.typedOwnerRows)}`,
        ];
  const failedLoad = report.failedLoad
    ? [
        `failed while loading: ${fixed(REPORT_TABS, report.failedLoad.tab)} rows ${rowList(report.failedLoad.rows)}`,
      ]
    : [];
  const failure =
    report.failure === null ? [] : [`run failure: ${fixed(RUN_FAILURES, report.failure)}`];
  return [
    ...counts,
    ...problemLines(report.problems),
    ...typed,
    ...failedLoad,
    ...failure,
    `run record: ${fixed(RECORD_STATES, report.record)}`,
  ];
}

/** Zero only when nothing was refused or failed and the run record was written (NFR4.3). */
export function exitCode(report: RunReport): 0 | 1 {
  const clean =
    report.failure === null &&
    report.record === "written" &&
    report.problems.length === 0 &&
    REPORT_TABS.every((tab) => report.counts[tab].refused === 0);
  return clean ? 0 : 1;
}

/** Prints a report and returns the exit code the run ends with. */
export function printReport(report: RunReport, write: Write): 0 | 1 {
  for (const line of formatReport(report)) write(line);
  return exitCode(report);
}
