import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  FINGERPRINT_KEY_SETTING,
  keyCheckValue,
  readFingerprintKey,
} from "../../src/data/family-fingerprint.ts";
import { IDENTITY_QUERY } from "../db/local-guard.ts";
import { FIXTURE_FOLDER, REPOSITORY_ROOT } from "./file-gate.ts";
import { TABS } from "./layout.ts";
import { type Answer, type Connection, LoaderFailure } from "./loader.ts";
import { NO_COUNTS } from "./report.ts";
import {
  connectWithListener,
  countsText,
  type DatabaseClient,
  localSettings,
  run,
  type RunnerDependencies,
} from "./runner.ts";
import { buildWorkbook } from "./test-workbook.ts";

/** The Runner with fakes for everything outside it. Every value here is invented. */
const SETTINGS = {
  databaseUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
  apiUrl: "http://127.0.0.1:54321",
};
const SECRET = "Kitalált Titok";
/** An invented fingerprint key for tests only; never a real one. */
const TEST_KEY_HEX = "0123456789abcdef".repeat(4);
const WORKBOOK = join(REPOSITORY_ROOT, FIXTURE_FOLDER, "workbook.xlsx");
const MAPPING = join(REPOSITORY_ROOT, FIXTURE_FOLDER, "mapping.json");
const ARGS = ["--workbook", WORKBOOK, "--mapping", MAPPING];
/** What no output may hold: any invented name, contact or text of the fixtures. */
const FIXTURE_VALUES = /kital[aá]lt|example|mesevár|erdőszél|megvan|\+36|0630|drop table|SUM\(/i;

const answer = (change: Partial<Answer> = {}): Answer => ({
  state: "success",
  reference: "record-id",
  code: null,
  ...change,
});
const ownerRequired = answer({
  state: "validation",
  reference: null,
  code: "field_invalid",
  field: "owner",
  reason: "one_required",
});

/** The invented parents a lookup would find once their families are loaded. */
const PARENTS = new Set([
  "Kitalált Málna Anna",
  "Kitalált Málna Béla",
  "Kitalált Szeder Csilla",
  "Kitalált Dió Dani",
]);

/** Answers as the database functions would for a first load of the invented workbook. */
function firstLoad(name: string, values: readonly unknown[]): Answer {
  if (name === "migration_find_parent") {
    return PARENTS.has(String(values[1]))
      ? answer({ reference: `parent ${String(values[1])}` })
      : answer({ reference: null, code: "parent_not_single" });
  }
  if (name === "migration_record_run") return answer();
  const payload = JSON.parse(String(values[2])) as Record<string, unknown>;
  const owned = ["owner_group_name", "owner_family_id", "owner_parent_id", "owner_name"].some(
    (key) => key in payload,
  );
  return name === "migration_load_family" || owned ? answer() : ownerRequired;
}

interface Fake {
  readonly communities?: number;
  readonly identity?: Record<string, unknown>;
  /** The answer of one function call; it may throw, as a database error does. */
  readonly respond?: (name: string, values: readonly unknown[], call: number) => unknown;
  readonly lostAfterError?: boolean;
  readonly communityFails?: boolean;
  /** The key check's answer (data safety U2); success when not given. */
  readonly keyCheck?: Answer;
}

function fakeDatabase(fake: Fake = {}) {
  const calls: { name: string; sql: string; values: readonly unknown[] }[] = [];
  const keyChecks: { name: string; sql: string; values: readonly unknown[] }[] = [];
  const state = { ended: 0, connected: 0, lost: false };
  const connection: Connection = {
    async query(sql, values = []) {
      const rows = (list: Record<string, unknown>[]) => ({ rows: list, rowCount: list.length });
      if (sql === IDENTITY_QUERY) {
        return rows([
          fake.identity ?? {
            database_name: "postgres",
            supabase_role: true,
            managed: true,
            jwt_hash: null,
          },
        ]);
      }
      if (sql.startsWith("select id from organizations")) {
        if (fake.communityFails) throw new Error(SECRET);
        return rows(Array.from({ length: fake.communities ?? 1 }, (_, id) => ({ id: `o${id}` })));
      }
      const name = /^select (\w+)\(/.exec(sql)![1]!;
      // The key check is kept apart, so the load calls keep their numbers.
      if (name === "migration_load_key_check") {
        keyChecks.push({ name, sql, values });
        return rows([{ result: fake.keyCheck ?? answer({ reference: null }) }]);
      }
      calls.push({ name, sql, values });
      try {
        return rows([{ result: (fake.respond ?? firstLoad)(name, values, calls.length) }]);
      } catch (error) {
        if (fake.lostAfterError) state.lost = true;
        throw error;
      }
    },
    end: async () => {
      state.ended += 1;
    },
    isLost: () => state.lost,
  };
  const connect = async () => {
    state.connected += 1;
    return connection;
  };
  return { calls, keyChecks, state, connect };
}

async function runWith(fake: Fake = {}, change: Partial<RunnerDependencies> = {}) {
  const database = fakeDatabase(fake);
  const lines: string[] = [];
  const code = await run({
    args: ARGS,
    write: (line) => lines.push(line),
    settings: () => SETTINGS,
    connect: database.connect,
    fingerprintKey: () => readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: TEST_KEY_HEX }),
    ...change,
  });
  const output = lines.join("\n");
  assert.equal(output.includes(SECRET), false);
  assert.equal(output.includes(TEST_KEY_HEX), false, "the key never reaches the report");
  return { code, lines, output, ...database };
}

const countLines = (families: string, todo: string, books: string) => [
  `families: ${families}`,
  `todo: ${todo}`,
  `books: ${books}`,
];
const counts = (read: number, loaded: number, refused: number, already = 0) =>
  `read ${read}, loaded ${loaded}, already loaded ${already}, changed and not updated 0, refused ${refused}`;
const nothing = counts(0, 0, 0);
const stopped = (failure: string, ...problems: string[]) => [
  ...countLines(nothing, nothing, nothing),
  ...problems,
  `run failure: ${failure}`,
  "run record: not_due",
];

describe("a run over the invented workbook", () => {
  it("loads families, then to-do tasks, then books, records the run and reports every row", async () => {
    const result = await runWith();
    assert.deepEqual(result.lines, [
      ...countLines(counts(5, 4, 1), counts(12, 8, 4), counts(9, 6, 3)),
      "families rows 9, 10: parent_rows_conflict",
      "todo rows 9, 10: duplicate_key_rows",
      "todo rows 11: owner: owner_not_mapped",
      "todo rows 15: owner: owner_not_found",
      "books rows 6: owner: owner_not_found",
      "books rows 9: title: empty",
      "books rows 11: owner: owner_not_found",
      "information: book owners kept as typed text 1, books rows 5",
      "run record: written",
    ]);
    assert.equal(result.code, 1);
    assert.equal(FIXTURE_VALUES.test(result.output), false);

    const order = result.calls.map((call) => call.name.replace("migration_", ""));
    assert.deepEqual(
      order.filter((name, index) => name !== order[index - 1]),
      ["load_family", "load_todo", "find_parent", "load_book", "record_run"],
    );
    // One lookup for each distinct owner cell, and none for the typed one.
    assert.equal(order.filter((name) => name === "find_parent").length, 6);
    assert.deepEqual(result.calls.at(-1)!.values, [
      "o0",
      "families:4.0.0.1_todo:8.0.4_books:6.0.3",
    ]);
    // Every value is a bound parameter; the statements hold none.
    assert.equal(FIXTURE_VALUES.test(result.calls.map((call) => call.sql).join("\n")), false);
    assert.equal(result.state.ended, 1);
  });

  it("gives a to-do task the identifier its family's load answered, also for a changed family", async () => {
    const result = await runWith({
      respond: (name, values) => {
        if (name !== "migration_load_family") return firstLoad(name, values);
        const family = (JSON.parse(String(values[2])) as { display_name: string }).display_name;
        return answer({
          state: "conflict",
          reference: `id of ${family}`,
          code: "idempotency_key_reused",
        });
      },
    });
    assert.match(result.lines[0]!, /changed and not updated 4, refused 1$/);
    const owners = result.calls
      .filter((call) => call.name === "migration_load_todo")
      .map((call) => (JSON.parse(String(call.values[2])) as Record<string, string>).owner_family_id)
      .filter(Boolean);
    assert.ok(owners.includes("id of Kitalált Mogyoró család"));
    assert.equal(result.calls.at(-1)!.values[1], "families:0.0.4.1_todo:8.0.4_books:6.0.3");
  });

  it("reports a refused answer by its fixed field and reason, and nothing else of it", async () => {
    const refusals: Partial<Answer>[] = [
      { code: "EMAIL_UNAVAILABLE", field: "parents.email" },
      { code: "EMAIL_INVALID", field: "parents.email" },
      { code: "field_invalid", field: "parents.phone", reason: "invalid" },
      { code: SECRET, field: SECRET, reason: SECRET },
      { code: "request_invalid" },
    ];
    let family = 0;
    const result = await runWith({
      respond: (name, values) =>
        name === "migration_load_family"
          ? answer({ state: "validation", reference: null, ...refusals[family++]! })
          : firstLoad(name, values),
    });
    assert.deepEqual(
      result.lines.filter((line) => line.startsWith("families rows")),
      [
        "families rows 2, 3: parents.email: email_unavailable",
        "families rows 4, 5: parents.email: invalid",
        "families rows 7: parents.phone: invalid",
        "families rows 8: unknown_field: refused",
        "families rows 9, 10: parent_rows_conflict",
      ],
    );
    // The fifth family never reached the database.
    assert.equal(family, 4);
  });

  it("ends with zero only for a run with nothing refused or failed", async () => {
    const folder = mkdtempSync(join(tmpdir(), "u15-run-"));
    try {
      const sheet = (name: string, columns: object, ...rows: string[][]) => ({
        name,
        rows: [Object.values(columns) as string[], ...rows],
      });
      const workbook = join(folder, "w.xlsx");
      const mapping = join(folder, "m.json");
      writeFileSync(
        workbook,
        buildWorkbook({
          sheets: [
            sheet(TABS.families.name, TABS.families.columns, [
              "Próba Szülő",
              "Próba Gyerek",
              "",
              "proba@example.test",
            ]),
            sheet(TABS.todo.name, TABS.todo.columns),
            sheet(TABS.books.name, TABS.books.columns),
          ],
        }),
      );
      writeFileSync(
        mapping,
        JSON.stringify({
          familyByChildCell: [{ childCell: "Próba Gyerek", family: "Próba család" }],
          parentCountByFamily: [{ family: "Próba család", count: 1 }],
          ownerByTopic: [],
        }),
      );
      const before = readdirSync(folder).sort();
      const result = await runWith({}, { args: ["--mapping", mapping, "--workbook", workbook] });
      assert.equal(result.code, 0, result.output);
      assert.equal(result.lines.at(-1), "run record: written");
      assert.deepEqual(readdirSync(folder).sort(), before, "no file is left behind");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("a run that must write nothing", () => {
  it("takes exactly the two paths", async () => {
    for (const args of [
      [],
      ["--workbook", WORKBOOK],
      [...ARGS, "--extra", "x"],
      ["--workbook", WORKBOOK, "--workbook", WORKBOOK],
      ["--workbook", "--mapping", "--mapping", MAPPING],
      ["--mapping", MAPPING, "--workbook"],
    ]) {
      const result = await runWith({}, { args });
      assert.deepEqual(result.lines, stopped("usage_invalid"), args.join(" "));
      assert.equal(result.state.connected, 0);
      assert.equal(result.code, 1);
    }
  });

  it("stops on an input file or its content before it connects", async () => {
    const cases: [string, readonly string[], RegExp][] = [
      [
        "a repository file",
        ["--workbook", join(REPOSITORY_ROOT, "package.json"), "--mapping", MAPPING],
        /run failure: workbook_inside_repository/,
      ],
      [
        "a repository mapping",
        ["--workbook", WORKBOOK, "--mapping", join(REPOSITORY_ROOT, "package.json")],
        /run failure: mapping_inside_repository/,
      ],
      [
        "a file that is no workbook",
        ["--workbook", MAPPING, "--mapping", MAPPING],
        /run failure: workbook_unreadable/,
      ],
      [
        "a mapping that is no JSON",
        ["--workbook", WORKBOOK, "--mapping", WORKBOOK],
        /run failure: mapping_unreadable/,
      ],
    ];
    for (const [label, args, expected] of cases) {
      const result = await runWith({}, { args });
      assert.match(result.output, expected, label);
      assert.equal(result.state.connected, 0, label);
      assert.equal(FIXTURE_VALUES.test(result.output), false, label);
    }
  });

  it("stops on the layout and on an unfinished mapping before it connects", async () => {
    const empty = await runWith({}, { readWorkbook: () => ({ ok: true, sheets: [] }) });
    assert.deepEqual(
      empty.lines,
      stopped(
        "layout_invalid",
        "layout families: tab_missing",
        "layout todo: tab_missing",
        "layout books: tab_missing",
      ),
    );
    const folder = mkdtempSync(join(tmpdir(), "u15-run-"));
    try {
      const mapping = join(folder, "m.json");
      const changed = JSON.parse(readFileSync(MAPPING, "utf8")) as { familyByChildCell: object[] };
      changed.familyByChildCell.shift();
      writeFileSync(mapping, JSON.stringify(changed));
      const result = await runWith({}, { args: ["--workbook", WORKBOOK, "--mapping", mapping] });
      assert.deepEqual(
        result.lines,
        stopped("mapping_incomplete", "families rows 2, 3: family_not_mapped"),
      );
      assert.equal(result.state.connected + empty.state.connected, 0);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("stops when the local-stack guard refuses an address or the database", async () => {
    for (const settings of [
      { ...SETTINGS, databaseUrl: SETTINGS.databaseUrl.replace("127.0.0.1", "db.example.test") },
      { ...SETTINGS, apiUrl: "https://api.example.test" },
      { ...SETTINGS, databaseUrl: SETTINGS.databaseUrl.replace(":postgres@", ":other@") },
    ]) {
      const result = await runWith({}, { settings: () => settings });
      assert.deepEqual(result.lines, stopped("local_stack_refused"));
      assert.equal(result.state.connected, 0);
    }
    const unmanaged = await runWith({
      identity: { database_name: "postgres", supabase_role: true, managed: false, jwt_hash: null },
    });
    assert.deepEqual(unmanaged.lines, stopped("local_stack_refused"));
    assert.deepEqual(unmanaged.calls, []);
    assert.equal(unmanaged.state.ended, 1, "the refused connection is closed");
  });

  it("stops unless the database holds exactly one community", async () => {
    for (const communities of [0, 2]) {
      const result = await runWith({ communities });
      assert.deepEqual(result.lines, stopped("community_not_single"));
      assert.deepEqual(result.calls, []);
      assert.equal(result.state.ended, 1);
    }
  });

  it("turns a failure before loading into a fixed code", async () => {
    const connecting = await runWith(
      {},
      {
        connect: async () => {
          throw new LoaderFailure("connection_lost");
        },
      },
    );
    assert.deepEqual(connecting.lines, stopped("connection_lost"));
    const community = await runWith({ communityFails: true });
    assert.deepEqual(community.lines, stopped("database_failed"));
    const reader = await runWith(
      {},
      {
        readWorkbook: () => {
          throw new Error(SECRET);
        },
      },
    );
    assert.deepEqual(reader.lines, stopped("unexpected_error"));
    const settings = await runWith(
      {},
      {
        settings: () => {
          throw new Error(SECRET);
        },
      },
    );
    assert.deepEqual(settings.lines, stopped("unexpected_error"));
  });

  it("stops without a usable fingerprint key before it connects (data safety U2, BR1.4)", async () => {
    for (const value of [undefined, "", "abc", `${TEST_KEY_HEX}0`, "g".repeat(64)]) {
      const result = await runWith(
        {},
        { fingerprintKey: () => readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: value }) },
      );
      assert.deepEqual(result.lines, stopped("fingerprint_key_invalid"));
      assert.equal(result.state.connected, 0);
      assert.deepEqual(result.calls, []);
    }
  });

  it("stops before any write when the database recorded another key (BR2.1)", async () => {
    const result = await runWith({
      keyCheck: answer({ state: "conflict", reference: null, code: "FINGERPRINT_KEY_MISMATCH" }),
    });
    assert.deepEqual(result.lines, stopped("fingerprint_key_invalid"));
    assert.equal(result.keyChecks.length, 1);
    assert.deepEqual(result.calls, [], "no family, to-do, book or run record");
    const odd = await runWith({ keyCheck: answer({ state: "denied", reference: null }) });
    assert.deepEqual(odd.lines, stopped("database_failed"));
    assert.deepEqual(odd.calls, []);
    assert.equal(result.code, 1);
    assert.equal(result.state.ended, 1);
  });

  it("sends only the key's check value, with the key check and with every family (BR1.3)", async () => {
    const result = await runWith();
    const key = readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: TEST_KEY_HEX });
    assert.ok(key.ok);
    const checkValue = keyCheckValue(key.key);
    assert.equal(result.keyChecks.length, 1, "once, before the first family");
    assert.deepEqual(result.keyChecks[0]!.values, [checkValue]);
    const families = result.calls.filter((call) => call.name === "migration_load_family");
    assert.ok(families.length > 0);
    for (const call of families) {
      assert.equal(call.values[3], checkValue);
      assert.match(String(call.values[0]), /^u15:family:[0-9a-f]{64}$/);
    }
    const sent = JSON.stringify(result.calls.map((call) => call.values));
    assert.equal(sent.includes(TEST_KEY_HEX), false, "the key itself never reaches the database");
  });
});

describe("a family that an earlier removal blocked (data safety U2, BR2.4)", () => {
  it("reports it by row with the fixed Hungarian explanation and loads the rest", async () => {
    let blocked = 0;
    const result = await runWith({
      respond: (name, values) => {
        if (name === "migration_load_family" && blocked === 0) {
          blocked += 1;
          return answer({ state: "conflict", reference: null, code: "family_blocked" });
        }
        return firstLoad(name, values);
      },
    });
    const line = result.lines.find((text) => text.includes("family_blocked"));
    assert.ok(line, "a report row for the blocked family");
    assert.match(line, /^families rows \d+(, \d+)*: family_blocked \(egy korábbi eltávolítás/);
    assert.match(result.lines[0]!, /^families: read 5, loaded 3, .* refused 2$/);
    assert.equal(FIXTURE_VALUES.test(result.output), false, "no name of the blocked family");
    assert.equal(result.lines.at(-1), "run record: written");
    assert.equal(result.code, 1);
  });
});

describe("a failure while loading", () => {
  const failingAt = (at: number, outcome: () => unknown): Fake["respond"] => {
    return (name, values, call) => (call === at ? outcome() : (firstLoad(name, values) as unknown));
  };
  const databaseError = () => {
    throw new Error(SECRET);
  };

  it("stops at once, records the run and prints the counts so far", async () => {
    // The call after the four families: the first to-do task.
    const result = await runWith({ respond: failingAt(5, databaseError) });
    assert.deepEqual(
      result.lines.slice(0, 3),
      countLines(counts(5, 4, 1), counts(12, 0, 2), counts(9, 0, 0)),
    );
    assert.deepEqual(result.lines.slice(-2), [
      "run failure: database_failed",
      "run record: written",
    ]);
    assert.deepEqual(
      result.calls.slice(4).map((call) => call.name),
      ["migration_load_todo", "migration_record_run"],
      "no retry and no later record",
    );
    assert.equal(result.calls.at(-1)!.values[1], "families:4.0.0.1_todo:0.0.2_books:0.0.0");
    assert.equal(result.code, 1);
  });

  it("says the connection is lost and that no run record was written", async () => {
    const result = await runWith({
      lostAfterError: true,
      respond: (name, values, call) => (call >= 3 ? databaseError() : firstLoad(name, values)),
    });
    assert.match(result.lines[0]!, /read 5, loaded 2,/);
    assert.deepEqual(result.lines.slice(-2), [
      "run failure: connection_lost",
      "run record: not_written",
    ]);
  });

  it("stops on an answer it cannot trust", async () => {
    for (const wrong of [
      () => null,
      () => ({ state: "success" }),
      () => answer({ state: "denied", reference: null, code: "admin_access_required" }),
      () => answer({ reference: null }),
    ]) {
      const result = await runWith({ respond: failingAt(1, wrong) });
      assert.deepEqual(result.lines.slice(-2), [
        "run failure: database_failed",
        "run record: written",
      ]);
    }
  });

  /** Fails the first call of one function; the error's text holds every value that call sent. */
  const failFirst = (target: string, outcome?: () => unknown): Fake["respond"] => {
    return (name, values) => {
      if (name !== target) return firstLoad(name, values) as unknown;
      if (outcome) return outcome();
      throw new Error(`${SECRET} ${values.join(" ")}`);
    };
  };
  const named = (lines: readonly string[]) =>
    lines.filter((line) => line.startsWith("failed while loading"));
  const failedRecords = [
    {
      kind: "family",
      call: "migration_load_family",
      line: "failed while loading: families rows 2, 3",
      counted: countLines(counts(5, 0, 0), counts(12, 0, 0), counts(9, 0, 0)),
      recorded: "families:0.0.0.0_todo:0.0.0_books:0.0.0",
    },
    {
      kind: "to-do task",
      call: "migration_load_todo",
      line: "failed while loading: todo rows 4",
      counted: countLines(counts(5, 4, 1), counts(12, 0, 2), counts(9, 0, 0)),
      recorded: "families:4.0.0.1_todo:0.0.2_books:0.0.0",
    },
    {
      kind: "book",
      call: "migration_load_book",
      line: "failed while loading: books rows 3",
      counted: countLines(counts(5, 4, 1), counts(12, 8, 4), counts(9, 0, 1)),
      recorded: "families:4.0.0.1_todo:8.0.4_books:0.0.1",
    },
  ];

  for (const { kind, call, line, counted, recorded } of failedRecords) {
    it(`names the ${kind} that failed to load by tab and rows only`, async () => {
      for (const outcome of [undefined, () => answer({ state: "denied", reference: null })]) {
        const result = await runWith({ respond: failFirst(call, outcome) });
        assert.deepEqual(result.lines.slice(0, 3), counted);
        assert.deepEqual(result.lines.slice(-3), [
          line,
          "run failure: database_failed",
          "run record: written",
        ]);
        assert.deepEqual(named(result.lines), [line]);
        assert.equal(FIXTURE_VALUES.test(result.output), false);
        assert.deepEqual(result.calls.at(-1)!.values, ["o0", recorded]);
      }
    });
  }

  it("names the books of an owner whose lookup fails, by tab and rows only", async () => {
    // The invented owner two books use.
    const owner = "Kitalált Dió Dani";
    for (const fail of [
      (values: readonly unknown[]): never => {
        throw new Error(`${SECRET} ${values.join(" ")}`);
      },
      () => answer({ state: "denied", reference: null }),
    ]) {
      const result = await runWith({
        respond: (name, values) =>
          name === "migration_find_parent" && values[1] === owner
            ? fail(values)
            : firstLoad(name, values),
      });
      assert.deepEqual(
        result.lines.slice(0, 3),
        countLines(counts(5, 4, 1), counts(12, 8, 4), counts(9, 0, 1)),
      );
      assert.deepEqual(result.lines.slice(-3), [
        "failed while loading: books rows 7, 8",
        "run failure: database_failed",
        "run record: written",
      ]);
      assert.equal(named(result.lines).length, 1);
      assert.equal(FIXTURE_VALUES.test(result.output), false);
      assert.deepEqual(result.calls.at(-1)!.values, [
        "o0",
        "families:4.0.0.1_todo:8.0.4_books:0.0.1",
      ]);
    }
  });

  it("loads no book when an owner lookup fails", async () => {
    const result = await runWith({
      respond: (name, values) =>
        name === "migration_find_parent" ? databaseError() : firstLoad(name, values),
    });
    assert.equal(
      result.calls.some((call) => call.name === "migration_load_book"),
      false,
    );
    assert.equal(result.calls.at(-1)!.name, "migration_record_run");
  });

  it("says when the run record could not be written, and ends non-zero", async () => {
    for (const record of [
      () => answer({ state: "validation", reference: null, code: "request_invalid" }),
      databaseError,
    ]) {
      const result = await runWith({
        respond: (name, values) =>
          name === "migration_record_run" ? record() : firstLoad(name, values),
      });
      assert.equal(result.lines.at(-1), "run record: not_written");
      assert.equal(result.code, 1);
    }
  });
});

describe("the run's own pieces", () => {
  it("writes the run record's counts in the one exact form", () => {
    const empty = { families: NO_COUNTS, todo: NO_COUNTS, books: NO_COUNTS };
    assert.equal(countsText(empty), "families:0.0.0.0_todo:0.0.0_books:0.0.0");
  });

  function fakeClient(fail: { connect?: boolean; query?: object } = {}) {
    const events = new EventEmitter();
    const client = {
      connect: async () => {
        assert.equal(events.listenerCount("error"), 1, "the listener is there before connecting");
        if (fail.connect) throw new Error(SECRET);
      },
      on: (event: "error", listener: (error: unknown) => void) => events.on(event, listener),
      query: async () => {
        if (fail.query) throw Object.assign(new Error(SECRET), fail.query);
        return { rows: [], rowCount: 0 };
      },
      end: async () => undefined,
    } satisfies DatabaseClient;
    return { client, events };
  }

  it("marks its connection lost when the driver says so, keeping no message", async () => {
    const { client, events } = fakeClient();
    const connection = await connectWithListener(client);
    await connection.query("select 1");
    assert.equal(connection.isLost(), false);
    events.emit("error", new Error(SECRET));
    assert.equal(connection.isLost(), true);
    await connection.end();
    await assert.rejects(
      connectWithListener(fakeClient({ connect: true }).client),
      (error: unknown) =>
        error instanceof LoaderFailure &&
        error.code === "connection_lost" &&
        !error.message.includes(SECRET),
    );
  });

  it("tells a lost connection from a refused statement", async () => {
    for (const [failure, lost] of [
      [{ code: "57P01" }, true],
      [{ code: "08006" }, true],
      [{ code: "ECONNRESET" }, true],
      [{ message: "Connection terminated unexpectedly" }, true],
      [{ message: "Client has encountered a connection error and is not queryable" }, true],
      [{ code: "23505" }, false],
      [{ code: "P0001" }, false],
    ] as const) {
      const connection = await connectWithListener(fakeClient({ query: failure }).client);
      await assert.rejects(connection.query("select 1"));
      assert.equal(connection.isLost(), lost, JSON.stringify(failure));
    }
  });

  it("reads the local settings as the other tools do", () => {
    const names = ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_ANON_KEY"] as const;
    const saved = names.map((name) => [name, process.env[name]] as const);
    const root = mkdtempSync(join(tmpdir(), "u15-settings-"));
    try {
      for (const name of names) delete process.env[name];
      assert.throws(() => localSettings(root), /Missing DATABASE_URL/);
      writeFileSync(
        join(root, ".env.service.local"),
        `DATABASE_URL=${SETTINGS.databaseUrl}\nSUPABASE_URL=${SETTINGS.apiUrl}\n`,
      );
      writeFileSync(join(root, ".env.database.local"), "SUPABASE_ANON_KEY=invented\n");
      assert.deepEqual(localSettings(root), { ...SETTINGS, publicKey: "invented" });
    } finally {
      for (const [name, value] of saved) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      rmSync(root, { recursive: true, force: true });
    }
  });
});
