import type { ColumnId } from "./layout.ts";

/**
 * What a run of the one-off load may say (BR180.14, NFR1.1, NFR4.2). Every text here comes from a fixed list and every
 * other value is a number: the types have no free-text field, so a cell value, a name, a file's content or a server
 * message has nowhere to go.
 */
export const REPORT_TABS = ["families", "todo", "books"] as const;
export type ReportTab = (typeof REPORT_TABS)[number];

export const FIELD_NAMES = [
  "display_name",
  "parents",
  "parents.display_name",
  "parents.email",
  "parents.phone",
  "parents.residence",
  "parents.occupation",
  "parents.hobby",
  "parents.how_i_support",
  "children.display_name",
  "topic",
  "description",
  "materials",
  "note",
  "priority",
  "status",
  "not_before",
  "deadline",
  "done_date",
  "owner",
  "title",
  "authors",
  "owner_parent_id",
  "owner_name",
  "unknown_field",
] as const;
export type FieldName = (typeof FIELD_NAMES)[number];

export const ROW_REASONS = [
  "family_not_mapped",
  "mapping_row_mismatch",
  "family_parent_count_mismatch",
  "parent_rows_conflict",
  "owner_not_mapped",
  "owner_not_found",
  "duplicate_key_rows",
  "phone_leading_digit_lost",
  "empty",
  "invalid",
  "required",
  "email_unavailable",
  "request_invalid",
  "not_found",
  "not_a_parent",
  "unknown",
  "one_only",
  "one_required",
  "not_before_after_deadline",
  "refused",
  "too_many",
  "merge_spans_columns",
  // Data safety U2 (BR2.4): a family that an earlier removal blocked.
  "family_blocked",
] as const;
export type RowReason = (typeof ROW_REASONS)[number];

/** What can be wrong with a read tab as a whole (BR180.2, NFR1.6). */
export const LAYOUT_REASONS = [
  "tab_missing",
  "tab_repeated",
  "header_missing",
  "header_repeated",
  "too_many_rows",
] as const;
export type LayoutReason = (typeof LAYOUT_REASONS)[number];

/** The mapping file's tables, by their fixed names; `top_level` stands for the file's outermost keys. */
export const MAPPING_TABLES = [
  "familyByChildCell",
  "parentCountByFamily",
  "familyByParentRow",
  "ownerByTopic",
  "ownerByTodoRow",
  "doneStatusPhrases",
  "bookOwnerByCell",
] as const;
export type MappingTable = (typeof MAPPING_TABLES)[number];
export const MAPPING_TABLE_NAMES = [...MAPPING_TABLES, "top_level"] as const;
export type MappingTableName = (typeof MAPPING_TABLE_NAMES)[number];

export const MAPPING_REASONS = [
  "mapping_invalid",
  "mapping_missing_table",
  "mapping_unknown_key",
  "mapping_repeated_entry",
  "mapping_repeated_key",
  "family_parent_count_mismatch",
] as const;
export type MappingReason = (typeof MAPPING_REASONS)[number];

/** Why a whole run failed or stopped. */
export const RUN_FAILURES = [
  "usage_invalid",
  "workbook_unreadable",
  "mapping_unreadable",
  "workbook_inside_repository",
  "mapping_inside_repository",
  "workbook_too_large",
  "mapping_too_large",
  "too_many_rows",
  "layout_invalid",
  "mapping_invalid",
  "mapping_repeated_entry",
  "mapping_repeated_key",
  "mapping_incomplete",
  "local_stack_refused",
  "community_not_single",
  "database_failed",
  "connection_lost",
  "unexpected_error",
  // Data safety U2 (BR2.1): the fingerprint key is missing, malformed or not the one the database recorded.
  "fingerprint_key_invalid",
] as const;
export type RunFailure = (typeof RUN_FAILURES)[number];

export const RECORD_STATES = ["written", "not_written", "not_due"] as const;
export type RecordState = (typeof RECORD_STATES)[number];

/** A problem of rows of one tab, with the row numbers as the spreadsheet shows them. */
export interface RowProblem {
  readonly kind: "rows";
  readonly tab: ReportTab;
  readonly rows: readonly number[];
  readonly field?: FieldName;
  readonly reason: RowReason;
}

/**
 * A bad mapping entry: the table's fixed name and the entry's position, from 1 in written order. It has no tab and no
 * row number. A problem of a whole table has no position.
 */
export interface MappingProblem {
  readonly kind: "mapping";
  readonly table: MappingTableName;
  readonly position?: number;
  readonly reason: MappingReason;
}

/** A problem of a read tab's layout. The column is told by its fixed header text, never by what the file holds. */
export interface LayoutProblem {
  readonly kind: "layout";
  readonly tab: ReportTab;
  readonly column?: ColumnId;
  readonly reason: LayoutReason;
}

export type Problem = RowProblem | MappingProblem | LayoutProblem;

export interface TabCounts {
  readonly read: number;
  readonly loaded: number;
  readonly alreadyLoaded: number;
  /** Changed and not updated; only a family can be. */
  readonly changed: number;
  readonly refused: number;
}

/**
 * The record being sent when the run failed, or the books of the owner being looked up (BR180.13, NFR4.2): the tab and
 * rows, from the plan. It is not a refusal and is part of no count.
 */
export interface FailedLoad {
  readonly tab: ReportTab;
  readonly rows: readonly number[];
}

export interface RunReport {
  readonly failedLoad?: FailedLoad;
  readonly counts: Readonly<Record<ReportTab, TabCounts>>;
  readonly problems: readonly Problem[];
  /** Rows whose book owner was kept as typed text because the mapping file said so: information, not a problem. */
  readonly typedOwnerRows: readonly number[];
  readonly failure: RunFailure | null;
  readonly record: RecordState;
}

export const NO_COUNTS: TabCounts = {
  read: 0,
  loaded: 0,
  alreadyLoaded: 0,
  changed: 0,
  refused: 0,
};

/** The report of a run that stopped before loading: nothing counted and no run record due. */
export function stoppedReport(failure: RunFailure, problems: readonly Problem[] = []): RunReport {
  return {
    counts: { families: NO_COUNTS, todo: NO_COUNTS, books: NO_COUNTS },
    problems,
    typedOwnerRows: [],
    failure,
    record: "not_due",
  };
}
