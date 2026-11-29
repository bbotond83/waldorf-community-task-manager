import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { buildFixture, SOURCE_FILE } from "../../scripts/spreadsheet-load/build-fixture.ts";
import { FIXTURE_FOLDER, REPOSITORY_ROOT } from "../../scripts/spreadsheet-load/file-gate.ts";
import type { CellSpec, WorkbookSpec } from "../../scripts/spreadsheet-load/test-workbook.ts";
import { openDirectoryDatabase, ORGANIZATION, SUPER_ADMIN, uuid } from "./directory-support.ts";
import { authenticated, callAs } from "./identity-support.ts";
import {
  FIXTURE_MAPPING,
  FIXTURE_WORKBOOK,
  GARDEN_GROUP,
  prepareOneCommunity,
  RUN_SCHEMA,
  runLoad,
} from "./migration-run-support.ts";
import { removalCall, rowCount } from "./migration-support.ts";
import { waitUntilBlocked } from "./removal-support.ts";
import { ensureAccount, openDatabase } from "./stack-support.ts";

/**
 * The whole one-off load over the invented workbook against the real database (U15; AC18.1.1 to AC18.1.3; NFR5.1,
 * NFR5.2, NFR6.5, NFR11.1).
 */
const FIXTURE_VALUES = /kital[aá]lt|example|mesevár|erdőszél|megvan|\+36|0630|drop table|SUM\(/i;

const VIEWER_ACCOUNT = uuid(9101);
const VIEWER_FAMILY = uuid(9102);
const VIEWER_PARENT = uuid(9103);

const countLine = (tab: string, read: number, loaded: number, already: number, refused: number) =>
  `${tab}: read ${read}, loaded ${loaded}, already loaded ${already}, changed and not updated 0, refused ${refused}`;

const ROW_PROBLEMS = [
  "families rows 9, 10: parent_rows_conflict",
  "todo rows 9, 10: duplicate_key_rows",
  "todo rows 11: owner: owner_not_mapped",
  "todo rows 15: owner: owner_not_found",
  "books rows 6: owner: owner_not_found",
  "books rows 9: title: empty",
  "books rows 11: owner: owner_not_found",
];
const TYPED = "information: book owners kept as typed text 1, books rows 5";

const FIRST_REPORT = [
  countLine("families", 5, 4, 0, 1),
  countLine("todo", 12, 8, 0, 4),
  countLine("books", 9, 6, 0, 3),
  ...ROW_PROBLEMS,
  TYPED,
  "run record: written",
];

const AGAIN_REPORT = [
  countLine("families", 5, 0, 4, 1),
  countLine("todo", 12, 0, 8, 4),
  countLine("books", 9, 0, 6, 3),
  ...ROW_PROBLEMS,
  TYPED,
  "run record: written",
];

const folders: string[] = [];

/** A temporary copy of the invented workbook and mapping, changed as a test asks. */
function changedInputs(
  change: (workbook: WorkbookSpec, mapping: Record<string, Record<string, unknown>[]>) => void,
): { workbook: string; mapping: string } {
  const folder = mkdtempSync(join(tmpdir(), "u15-migration-"));
  folders.push(folder);
  const source = JSON.parse(
    readFileSync(join(REPOSITORY_ROOT, FIXTURE_FOLDER, SOURCE_FILE), "utf8"),
  ) as WorkbookSpec;
  const mapping = JSON.parse(readFileSync(FIXTURE_MAPPING, "utf8")) as Record<
    string,
    Record<string, unknown>[]
  >;
  change(source, mapping);
  const paths = { workbook: join(folder, "w.xlsx"), mapping: join(folder, "m.json") };
  writeFileSync(paths.workbook, buildFixture(JSON.stringify(source)));
  writeFileSync(paths.mapping, JSON.stringify(mapping));
  return paths;
}

type Rows = (readonly CellSpec[])[];

/** The same sheet sorted differently: rows move, the merged pair stays together, and the overrides follow. */
function resorted() {
  return changedInputs((workbook, mapping) => {
    const [parents, todo, books] = workbook.sheets as unknown as {
      rows: Rows;
      merges?: string[];
    }[];
    const p = parents!.rows;
    parents!.rows = [p[0]!, p[9]!, p[8]!, p[7]!, p[6]!, p[5]!, p[4]!, p[3]!, p[1]!, p[2]!];
    parents!.merges = ["B9:B10", "E9:E10"];
    mapping.familyByParentRow![0]!.row = 4;
    todo!.rows = [...todo!.rows.slice(0, 3), ...todo!.rows.slice(3).reverse()];
    const moved = todo!.rows.findIndex((row) => row[3] === "Kapu javítása") + 1;
    mapping.ownerByTodoRow![0]!.row = moved;
    books!.rows = [...books!.rows.slice(0, 2), ...books!.rows.slice(2).reverse()];
  });
}

describe(`the one-off load from end to end in ${RUN_SCHEMA}`, () => {
  let db: pg.Client;
  let observer: pg.Client;

  before(async () => {
    db = await openDirectoryDatabase(RUN_SCHEMA);
    observer = await openDatabase();
    await prepareOneCommunity(db);
  });

  after(async () => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
    await observer?.end();
    await db?.end();
  });

  const rows = async (sql: string, values: unknown[] = []) =>
    (await db.query(sql, values)).rows as Record<string, unknown>[];

  /** Everything a run stores, to show that a later run added and changed nothing. */
  async function stored(): Promise<string> {
    const parts: unknown[] = [];
    // One query at a time: they share one connection.
    for (const sql of [
      "select id, display_name, status from families order by id",
      "select p.id, p.family_id, p.display_name, p.status, pp.* from parents p left join parent_profiles pp on pp.parent_id = p.id order by p.id",
      "select id, family_id, display_name from children order by id",
      "select * from todo_tasks order by id",
      "select * from books order by id",
      "select source_key, family_id, payload_hash from migration_loads order by source_key",
    ]) {
      parts.push(await rows(sql));
    }
    return JSON.stringify(parts);
  }

  // One query at a time: they share one connection.
  const totals = async () => ({
    families: await rowCount(db, "families"),
    parents: await rowCount(db, "parents"),
    children: await rowCount(db, "children"),
    tasks: await rowCount(db, "todo_tasks"),
    books: await rowCount(db, "books"),
    records: await rowCount(db, "audit_events", "action = 'migration.run'"),
  });

  const WHOLE = { families: 4, parents: 5, children: 6, tasks: 8, books: 6 };

  it("loads the invented workbook and reports every refused row without a value", async () => {
    const result = await runLoad(FIXTURE_WORKBOOK, FIXTURE_MAPPING);
    assert.deepEqual(result.lines, FIRST_REPORT);
    assert.equal(result.code, 1);
    assert.equal(FIXTURE_VALUES.test(result.lines.join("\n")), false);
    assert.deepEqual(await totals(), { ...WHOLE, records: 1 });
    const [record] = await rows(
      "select target_type, target_id, details from audit_events where action = 'migration.run'",
    );
    assert.deepEqual(record, {
      target_type: "community",
      target_id: ORGANIZATION,
      details: "families:4.0.0.1_todo:8.0.4_books:6.0.3",
    });
  });

  it("stores the values as the rules say, with the owners from the mapping file", async () => {
    const [bela] = await rows(
      `select pp.email_on_record, pp.phone, pp.residence, pp.sharing_consent
         from parents p join parent_profiles pp on pp.parent_id = p.id where p.display_name = 'Kitalált Málna Béla'`,
    );
    assert.deepEqual(bela, {
      email_on_record: "kitalalt.malna.bela@example.test",
      phone: "06301234567",
      residence: "Kitaláltfalva",
      sharing_consent: false,
    });
    const tasks = await rows(
      `select t.topic, t.description, t.note, t.status, t.priority, t.owner_group_id, f.display_name as family,
              to_char(t.done_at at time zone 'Europe/Budapest', 'YYYY-MM-DD') as done_on
         from todo_tasks t left join families f on f.id = t.owner_family_id order by t.topic`,
    );
    const task = (topic: string) => tasks.find((one) => String(one.topic).startsWith(topic))!;
    const painted = task("Kitalált kerítés - Lécek festése");
    assert.deepEqual(
      [painted.status, painted.done_on, painted.owner_group_id, painted.priority],
      ["done", "2026-04-18", GARDEN_GROUP, 1],
    );
    assert.equal(task("Kitalált kerítés - Kapu javítása").family, "Kitalált Mogyoró család");
    const long = task("Kitalált komposztáló");
    assert.ok([...String(long.topic)].length <= 200);
    assert.ok(String(long.description).length > 200);
    assert.equal(
      task("Kitalált udvar - Képlet-szerű szöveg").note,
      "Státusz (hol tartunk?): =SUM(A1:A9)\nEgyéb megjegyzés: '; drop table families; --",
    );
    assert.equal(
      tasks.filter((one) => one.topic === "Kitalált locsolás - Tömlő cseréje").length,
      2,
    );

    const books = await rows(
      `select b.title, b.owner_name, p.display_name as parent, p.account_id
         from books b left join parents p on p.id = b.owner_parent_id order by b.title, b.id`,
    );
    assert.deepEqual(
      books.map((book) => [book.title, book.parent, book.owner_name, book.account_id]),
      [
        ["1984", "Kitalált Málna Béla", null, null],
        ["Kitalált Atlasz", null, "Kitalált óvoda könyve", null],
        ["Kitalált Leporelló", "Kitalált Dió Dani", null, null],
        ["Kitalált Leporelló", "Kitalált Dió Dani", null, null],
        ["Kitalált Mese", "Kitalált Málna Anna", null, null],
        ["Kitalált Versek", "Kitalált Szeder Csilla", null, null],
      ],
    );
  });

  it("adds and changes nothing on a second run", async () => {
    const before = await stored();
    const result = await runLoad(FIXTURE_WORKBOOK, FIXTURE_MAPPING);
    assert.deepEqual(result.lines, AGAIN_REPORT);
    assert.equal(await stored(), before);
    assert.deepEqual(await totals(), { ...WHOLE, records: 2 });
  });

  it("adds and changes nothing when the rows have been sorted differently", async () => {
    const before = await stored();
    const paths = resorted();
    const result = await runLoad(paths.workbook, paths.mapping);
    assert.deepEqual(result.lines.slice(0, 3), AGAIN_REPORT.slice(0, 3), result.lines.join("\n"));
    assert.equal(await stored(), before);
  });

  it("shows another parent none of the details a loaded parent has not shared", async () => {
    await ensureAccount(db, { id: VIEWER_ACCOUNT, organization: ORGANIZATION });
    await db.query(
      "insert into families (id, organization_id, display_name) values ($1, $2, 'Néző család')",
      [VIEWER_FAMILY, ORGANIZATION],
    );
    await db.query(
      "insert into parents (id, organization_id, family_id, display_name, account_id) values ($1, $2, $3, 'Néző Szülő', $4)",
      [VIEWER_PARENT, ORGANIZATION, VIEWER_FAMILY, VIEWER_ACCOUNT],
    );
    await db.query(
      "insert into app_role_grants (subject_id, role, scope_type, scope_id, organization_id) values ($1, 'parent', 'family', $2, $3)",
      [VIEWER_ACCOUNT, VIEWER_FAMILY, ORGANIZATION],
    );
    await db.query(
      "insert into app_authorization_versions (subject_id, authorization_version) select subject_id, 1 from app_role_grants on conflict do nothing",
    );
    const list = await callAs(db, RUN_SCHEMA, authenticated(VIEWER_ACCOUNT), "directory_list()");
    const seen = JSON.stringify(list);
    assert.match(seen, /Kitalált Málna Anna/, "loaded parents are listed by name");
    for (const hidden of [
      "Kitalált asztalos",
      "Kertészkedés",
      "Sütés az ünnepekre",
      'Kitalált kertész"',
      "+36 30 111 2222",
      "kitalalt.malna.anna@example.test",
      "Kitaláltfalva",
    ]) {
      assert.equal(seen.includes(hidden), false, hidden);
    }
  });

  it("lets the app remove loaded records, and a later run gives a removed family nothing new", async () => {
    const parentId = async (name: string) =>
      String((await rows("select id from parents where display_name = $1", [name]))[0]!.id);
    const [szeder] = await rows(
      "select id from families where display_name = 'Kitalált Szeder család'",
    );
    for (const [kind, id, key] of [
      ["parent", await parentId("Kitalált Málna Béla"), "u15-run-parent"],
      ["family", String(szeder!.id), "u15-run-family"],
    ] as const) {
      const call = await removalCall(db, kind, id, key);
      const answered = await callAs(
        db,
        RUN_SCHEMA,
        authenticated(SUPER_ADMIN),
        call.sql,
        call.values,
      );
      assert.equal((answered as { state: string }).state, "success", JSON.stringify(answered));
    }
    // The account-less owners' books have lost their owner, and nothing of the removed people is left on them.
    const orphaned = await rows(
      "select title, owner_parent_id, owner_name from books where title in ('1984', 'Kitalált Versek') order by title",
    );
    assert.deepEqual(
      orphaned.map((book) => [book.owner_parent_id, book.owner_name]),
      [
        [null, null],
        [null, null],
      ],
    );
    assert.equal(
      await rowCount(db, "parent_profiles", "email_on_record like 'kitalalt.szeder%'"),
      0,
    );

    const removed = await rows("select status from families where id = $1", [szeder!.id]);
    assert.notEqual(removed[0]?.status, "active");
    const tasks = await rowCount(db, "todo_tasks");
    const families = await rowCount(db, "families");
    const parents = await rowCount(db, "parents");
    const paths = changedInputs((workbook) => {
      (workbook.sheets[1]!.rows as Rows).push(["Kitalált udvar", null, null, "Új feladat"]);
    });
    const result = await runLoad(paths.workbook, paths.mapping);
    assert.ok(
      result.lines.includes("todo rows 17: owner: owner_not_found"),
      result.lines.join("\n"),
    );
    assert.equal(await rowCount(db, "todo_tasks"), tasks, "no new task for a removed family");
    // The removed people are not created again.
    assert.deepEqual(
      [await rowCount(db, "families"), await rowCount(db, "parents")],
      [families, parents],
    );
  });

  it("leaves only whole records when the connection breaks part-way, and a rerun completes them", async () => {
    await prepareOneCommunity(db);
    const holder = await openDatabase();
    let loading: pg.Client | undefined;
    let result: Awaited<ReturnType<typeof runLoad>>;
    try {
      // The books table is held, so the run stops inside its first book load.
      await holder.query("begin");
      await holder.query(`lock table ${RUN_SCHEMA}.books in access exclusive mode`);
      const running = runLoad(FIXTURE_WORKBOOK, FIXTURE_MAPPING, (client) => {
        loading = client;
      });
      for (let attempt = 0; attempt < 200 && !loading; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.ok(loading, "the run connected");
      await waitUntilBlocked(observer, loading);
      const pid = (loading as unknown as { processID: number }).processID;
      await observer.query("select pg_terminate_backend($1)", [pid]);
      result = await running;
    } finally {
      await holder.query("rollback");
      await holder.end();
    }
    assert.deepEqual(result.lines.slice(0, 3), [
      countLine("families", 5, 4, 0, 1),
      countLine("todo", 12, 8, 0, 4),
      countLine("books", 9, 0, 0, 1),
    ]);
    assert.deepEqual(result.lines.slice(-2), [
      "run failure: connection_lost",
      "run record: not_written",
    ]);
    assert.equal(result.code, 1);
    assert.equal(FIXTURE_VALUES.test(result.lines.join("\n")), false);
    assert.deepEqual(await totals(), { ...WHOLE, books: 0, records: 0 });

    const again = await runLoad(FIXTURE_WORKBOOK, FIXTURE_MAPPING);
    assert.deepEqual(again.lines.slice(0, 3), [
      countLine("families", 5, 0, 4, 1),
      countLine("todo", 12, 0, 8, 4),
      countLine("books", 9, 6, 0, 3),
    ]);
    assert.deepEqual(await totals(), { ...WHOLE, records: 1 });
  });

  it("writes nothing when a whole-run check or the one-community rule fails", async () => {
    await prepareOneCommunity(db);
    const unmapped = changedInputs((_workbook, mapping) => {
      mapping.familyByChildCell!.shift();
    });
    const stopped = await runLoad(unmapped.workbook, unmapped.mapping);
    assert.ok(stopped.lines.includes("run failure: mapping_incomplete"));
    await db.query("insert into organizations (id, name) values ($1, 'Másik iskola')", [
      uuid(9002),
    ]);
    const two = await runLoad(FIXTURE_WORKBOOK, FIXTURE_MAPPING);
    assert.deepEqual(two.lines.slice(-2), [
      "run failure: community_not_single",
      "run record: not_due",
    ]);
    assert.deepEqual(await totals(), {
      families: 0,
      parents: 0,
      children: 0,
      tasks: 0,
      books: 0,
      records: 0,
    });
  });
});
