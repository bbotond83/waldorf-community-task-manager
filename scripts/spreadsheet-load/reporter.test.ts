import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Problem, type RunReport, stoppedReport, type TabCounts } from "./report.ts";
import { exitCode, formatReport, printReport } from "./reporter.ts";

const counts = (values: Partial<TabCounts> = {}): TabCounts => ({
  read: 0,
  loaded: 0,
  alreadyLoaded: 0,
  changed: 0,
  refused: 0,
  ...values,
});

const clean: RunReport = {
  counts: {
    families: counts({ read: 3, loaded: 2, alreadyLoaded: 1 }),
    todo: counts({ read: 4, loaded: 4 }),
    books: counts({ read: 2, loaded: 2 }),
  },
  problems: [],
  typedOwnerRows: [],
  failure: null,
  record: "written",
};

describe("a blocked family and a key failure (data safety U2)", () => {
  it("names a blocked family by row with the fixed Hungarian explanation, and nothing else of it (BR2.4)", () => {
    const report: RunReport = {
      ...clean,
      problems: [{ kind: "rows", tab: "families", rows: [7], reason: "family_blocked" }],
    };
    assert.ok(
      formatReport(report).includes(
        "families rows 7: family_blocked (egy korábbi eltávolítás letiltotta ennek a családnak az újbóli betöltését; ha mégis kell, vegye fel kézzel)",
      ),
    );
    assert.equal(exitCode(report), 1);
  });

  it("stops with a fixed failure word for a missing or different key, and no run record (BR2.1)", () => {
    const lines = formatReport(stoppedReport("fingerprint_key_invalid"));
    assert.deepEqual(lines.slice(-2), [
      "run failure: fingerprint_key_invalid",
      "run record: not_due",
    ]);
  });
});

describe("the report's output", () => {
  it("gives the counts of the three tabs and the run record", () => {
    assert.deepEqual(formatReport(clean), [
      "families: read 3, loaded 2, already loaded 1, changed and not updated 0, refused 0",
      "todo: read 4, loaded 4, already loaded 0, changed and not updated 0, refused 0",
      "books: read 2, loaded 2, already loaded 0, changed and not updated 0, refused 0",
      "run record: written",
    ]);
  });

  it("orders problems by tab, then row, whatever order they were found in", () => {
    const problems: Problem[] = [
      { kind: "rows", tab: "books", rows: [2], field: "title", reason: "empty" },
      { kind: "rows", tab: "todo", rows: [11], reason: "owner_not_found" },
      { kind: "rows", tab: "families", rows: [9, 4], reason: "parent_rows_conflict" },
      { kind: "rows", tab: "todo", rows: [3], reason: "owner_not_mapped" },
      { kind: "rows", tab: "families", rows: [2], field: "parents.phone", reason: "invalid" },
      { kind: "rows", tab: "families", rows: [2], field: "parents.email", reason: "invalid" },
    ];
    const lines = formatReport({ ...clean, problems }).slice(3, -1);
    assert.deepEqual(lines, [
      "families rows 2: parents.email: invalid",
      "families rows 2: parents.phone: invalid",
      "families rows 4, 9: parent_rows_conflict",
      "todo rows 3: owner_not_mapped",
      "todo rows 11: owner_not_found",
      "books rows 2: title: empty",
    ]);
    assert.deepEqual(
      formatReport({ ...clean, problems: [...problems].reverse() }).slice(3, -1),
      lines,
    );
  });

  it("labels a mapping file position, with no tab and no row number", () => {
    const report = stoppedReport("mapping_invalid", [
      { kind: "mapping", table: "ownerByTopic", position: 12, reason: "mapping_invalid" },
      { kind: "mapping", table: "familyByChildCell", reason: "mapping_missing_table" },
      { kind: "mapping", table: "ownerByTopic", position: 2, reason: "mapping_invalid" },
    ]);
    assert.deepEqual(formatReport(report).slice(3), [
      "mapping file table familyByChildCell: mapping_missing_table",
      "mapping file table ownerByTopic, mapping file position 2: mapping_invalid",
      "mapping file table ownerByTopic, mapping file position 12: mapping_invalid",
      "run failure: mapping_invalid",
      "run record: not_due",
    ]);
  });

  it("keeps the same order when two problems differ only in a late part", () => {
    const rowProblems: Problem[] = [
      { kind: "rows", tab: "todo", rows: [4], field: "topic", reason: "invalid" },
      { kind: "rows", tab: "todo", rows: [4], reason: "owner_not_mapped" },
      { kind: "rows", tab: "todo", rows: [4], field: "topic", reason: "empty" },
      { kind: "rows", tab: "todo", rows: [4], reason: "duplicate_key_rows" },
      { kind: "rows", tab: "todo", rows: [4], reason: "duplicate_key_rows" },
      { kind: "rows", tab: "todo", rows: [], reason: "refused" },
    ];
    const mappingProblems: Problem[] = [
      { kind: "mapping", table: "ownerByTopic", position: 3, reason: "mapping_repeated_key" },
      { kind: "mapping", table: "ownerByTopic", position: 3, reason: "mapping_invalid" },
      { kind: "mapping", table: "ownerByTopic", reason: "mapping_missing_table" },
      { kind: "mapping", table: "ownerByTopic", reason: "mapping_missing_table" },
    ];
    const expected = [
      "mapping file table ownerByTopic: mapping_missing_table",
      "mapping file table ownerByTopic: mapping_missing_table",
      "mapping file table ownerByTopic, mapping file position 3: mapping_invalid",
      "mapping file table ownerByTopic, mapping file position 3: mapping_repeated_key",
      "todo rows : refused",
      "todo rows 4: duplicate_key_rows",
      "todo rows 4: duplicate_key_rows",
      "todo rows 4: owner_not_mapped",
      "todo rows 4: topic: empty",
      "todo rows 4: topic: invalid",
    ];
    const problems = [...rowProblems, ...mappingProblems];
    for (const order of [problems, [...problems].reverse()]) {
      assert.deepEqual(formatReport({ ...clean, problems: order }).slice(3, -1), expected);
    }
  });

  it("tells a layout problem by tab and fixed header text, before everything else", () => {
    const problems: Problem[] = [
      { kind: "rows", tab: "families", rows: [2], reason: "merge_spans_columns" },
      { kind: "layout", tab: "books", reason: "too_many_rows" },
      { kind: "layout", tab: "todo", column: "priority", reason: "header_repeated" },
      { kind: "layout", tab: "todo", column: "topic", reason: "header_missing" },
      { kind: "layout", tab: "todo", reason: "tab_repeated" },
      { kind: "layout", tab: "todo", column: "topic", reason: "header_repeated" },
      { kind: "layout", tab: "families", column: "phone", reason: "header_missing" },
    ];
    const expected = [
      'layout families column "Telefonszám": header_missing',
      "layout todo: tab_repeated",
      'layout todo column "Téma": header_missing',
      'layout todo column "Téma": header_repeated',
      'layout todo column "Prio": header_repeated',
      "layout books: too_many_rows",
      "families rows 2: merge_spans_columns",
    ];
    for (const order of [problems, [...problems].reverse()]) {
      assert.deepEqual(formatReport({ ...clean, problems: order }).slice(3, -1), expected);
    }
  });

  it("prints no free text from a layout problem or a bad number, even if the types were bypassed", () => {
    const secret = "Kitalált Titok";
    const report = {
      ...clean,
      problems: [
        { kind: "layout", tab: secret, column: secret, reason: secret },
        { kind: "layout", tab: "todo", column: "toString", reason: "header_missing" },
        { kind: "rows", tab: "todo", rows: [-1, 1.5], reason: "empty" },
      ],
    } as unknown as RunReport;
    const output = formatReport(report).join("\n");
    assert.equal(output.includes(secret), false);
    assert.equal(output.includes("function"), false);
    assert.match(output, /layout todo column unknown_code: header_missing/);
    assert.match(output, /todo rows unknown_number, unknown_number: empty/);
  });

  it("never prints a text that is not on a fixed list, even if the types were bypassed", () => {
    const secret = "Kitalált Titok";
    const report = {
      ...clean,
      problems: [
        { kind: "rows", tab: secret, rows: [secret], field: secret, reason: secret },
        { kind: "mapping", table: secret, position: secret, reason: secret },
      ],
      failure: secret,
      record: secret,
    } as unknown as RunReport;
    assert.equal(formatReport(report).join("\n").includes(secret), false);
  });

  it("names the record that failed to load just before the run failure", () => {
    const failed: RunReport = {
      ...clean,
      typedOwnerRows: [5],
      failedLoad: { tab: "families", rows: [9, 4] },
      failure: "database_failed",
    };
    assert.deepEqual(formatReport(failed).slice(-4), [
      "information: book owners kept as typed text 1, books rows 5",
      "failed while loading: families rows 4, 9",
      "run failure: database_failed",
      "run record: written",
    ]);
    assert.equal(exitCode(failed), 1);
  });

  it("prints no free text from a failed load, even if the types were bypassed", () => {
    const secret = "Kitalált Titok";
    const report = {
      ...clean,
      failedLoad: { tab: secret, rows: [secret] },
    } as unknown as RunReport;
    const output = formatReport(report).join("\n");
    assert.equal(output.includes(secret), false);
    assert.match(output, /failed while loading: unknown_code rows unknown_number/);
  });

  it("lists typed-text owners as information", () => {
    const lines = formatReport({ ...clean, typedOwnerRows: [8, 5] });
    assert.equal(lines.at(-2), "information: book owners kept as typed text 2, books rows 5, 8");
  });
});

describe("the exit code", () => {
  const refusedRow: RunReport = {
    ...clean,
    counts: { ...clean.counts, books: counts({ read: 2, loaded: 1, refused: 1 }) },
    problems: [{ kind: "rows", tab: "books", rows: [3], field: "title", reason: "empty" }],
  };

  it("is zero for a clean run, with typed-text owners and changed families too", () => {
    assert.equal(exitCode(clean), 0);
    assert.equal(
      exitCode({
        ...clean,
        typedOwnerRows: [5],
        counts: { ...clean.counts, families: counts({ read: 1, changed: 1 }) },
      }),
      0,
    );
  });

  it("is not zero for a refused row, a listed problem or a refused count on its own", () => {
    assert.equal(exitCode(refusedRow), 1);
    assert.equal(exitCode({ ...clean, problems: refusedRow.problems }), 1);
    assert.equal(exitCode({ ...refusedRow, problems: [] }), 1);
  });

  it("is not zero for a failed run, a run record not written or a run record not due", () => {
    assert.equal(exitCode({ ...clean, failure: "connection_lost" }), 1);
    assert.equal(exitCode({ ...clean, record: "not_written" }), 1);
    assert.equal(exitCode({ ...clean, record: "not_due" }), 1);
    assert.equal(exitCode(stoppedReport("too_many_rows")), 1);
  });

  it("is returned after every line has gone to the given writer", () => {
    const written: string[] = [];
    assert.equal(
      printReport(refusedRow, (line) => written.push(line)),
      1,
    );
    assert.deepEqual(written, formatReport(refusedRow));
  });
});
