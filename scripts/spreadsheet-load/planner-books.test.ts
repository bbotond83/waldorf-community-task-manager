import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { checkLayout, type TableRow, type Tables } from "./layout-check.ts";
import { TABS } from "./layout.ts";
import { type Mapping, readMapping } from "./mapping-reader.ts";
import { type BookPlan, planBookOwners, planBooks } from "./planner-books.ts";
import { bookKey } from "./source-keys.ts";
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

const mapping = (bookOwnerByCell: Mapping["bookOwnerByCell"] = []): Mapping => ({
  familyByChildCell: [],
  parentCountByFamily: [],
  familyByParentRow: [],
  ownerByTopic: [],
  ownerByTodoRow: [],
  doneStatusPhrases: [],
  bookOwnerByCell,
});

type Values = Partial<Record<keyof TableRow<"books">["cells"], string | Cell>>;

const bookRows = (...values: Values[]): TableRow<"books">[] =>
  values.map((value, index) => ({
    row: index + 3,
    cells: Object.fromEntries(
      Object.entries({ title: "Cím", authors: "Szerző", owner: "Gazda", ...value }).map(
        ([column, one]) => [column, typeof one === "string" ? { type: "text", value: one } : one],
      ),
    ),
  }));

/** The one parent each looked-up name of the invented workbook would find. */
const FOUND = new Map([
  ["Kitalált Málna Anna", "id-anna"],
  ["Kitalált Málna Béla", "id-bela"],
  ["Kitalált Szeder Csilla", "id-csilla"],
  ["Kitalált Dió Dani", "id-dani"],
]);

function lookedUp(owners: readonly { ownerKey: string; name: string | null }[]) {
  return new Map(
    owners.flatMap(({ ownerKey, name }) => {
      const id = name === null ? undefined : FOUND.get(name);
      return id === undefined ? [] : [[ownerKey, id] as const];
    }),
  );
}

function plan(rows: readonly TableRow<"books">[], map: Mapping): BookPlan {
  const owners = planBookOwners(rows, map);
  return planBooks(owners, map, lookedUp(owners.owners));
}

describe("planning the books", () => {
  it("asks once for each distinct owner cell, with the mapping file's name or no lookup", () => {
    const owners = planBookOwners(fixtureTables().books, fixtureMapping());
    assert.deepEqual(
      owners.owners.map((owner) => owner.name),
      [
        "Kitalált Málna Anna",
        "Kitalált Szeder Csilla",
        null,
        "Kitalált Ismeretlen",
        "Kitalált Dió Dani",
        "Kitalált Málna Béla",
        "Kitalált Áfonya Feri",
      ],
    );
  });

  it("plans the invented workbook's books: matched, mapped, typed and unmatched owners", () => {
    const result = plan(fixtureTables().books, fixtureMapping());
    assert.deepEqual(result.refused, [
      { kind: "rows", tab: "books", rows: [9], field: "title", reason: "empty" },
    ]);
    const payload = (row: number) => result.books.find((book) => book.row === row)!.payload;
    assert.deepEqual(payload(3), {
      title: "Kitalált Mese",
      authors: "Kitalált Szerző",
      description: "Rövid, kitalált leírás.\nKét sorban.",
      owner_parent_id: "id-anna",
    });
    assert.equal(payload(4).owner_parent_id, "id-csilla");
    assert.deepEqual(payload(5), {
      title: "Kitalált Atlasz",
      authors: "Kitalált Térképész",
      owner_name: "Kitalált óvoda könyve",
    });
    // No match and no entry: sent with no owner, never as typed text.
    assert.deepEqual(payload(6), { title: "Kitalált Regény", authors: "Kitalált Szerző" });
    assert.equal(payload(10).title, "1984", "a number as its shown text");
    assert.deepEqual(payload(11), { title: "Kitalált Gazdátlan", authors: "Kitalált Szerző" });
    assert.deepEqual(
      result.books.filter((book) => book.typedOwner).map((book) => book.row),
      [5],
    );
    assert.deepEqual(
      result.books.filter((book) => book.row === 7 || book.row === 8).map((book) => book.sourceKey),
      [
        bookKey("Kitalált Leporelló", "Kitalált Rajzoló", 1),
        bookKey("Kitalált Leporelló", "Kitalált Rajzoló", 2),
      ],
    );
  });

  it("refuses an empty owner, title or authors, each by its field, and an unreadable cell", () => {
    const result = plan(
      bookRows(
        { title: " ", authors: "", owner: "\n" },
        { description: { type: "error", value: "#N/A" } },
      ),
      mapping(),
    );
    assert.deepEqual(result.books, []);
    assert.deepEqual(
      result.refused.map((problem) => `${problem.rows[0]} ${problem.field} ${problem.reason}`),
      ["3 title empty", "3 authors empty", "3 owner empty", "4 description invalid"],
    );
  });

  it("takes typed text only from the mapping file, as one line, and looks nothing up for it", () => {
    const map = mapping([{ ownerCell: "közös polc", keepAsText: true }]);
    const owners = planBookOwners(bookRows({ owner: " Közös\n  polc " }), map);
    assert.deepEqual(owners.owners, [{ ownerKey: "közös polc", name: null }]);
    // Even if a parent had that name.
    const result = planBooks(owners, map, new Map([["közös polc", "id"]]));
    assert.deepEqual(result.books[0]!.payload, {
      title: "Cím",
      authors: "Szerző",
      owner_name: "Közös polc",
    });
  });

  it("does not look up a name longer than a parent's name can be", () => {
    const owners = planBookOwners(bookRows({ owner: "á".repeat(201) }), mapping());
    assert.equal(owners.owners[0]!.name, null);
    assert.equal(
      planBookOwners(bookRows({ owner: "á".repeat(200) }), mapping()).owners[0]!.name?.length,
      200,
    );
  });

  it("refuses every row of a title and author whose rows differ, the owner included", () => {
    const map = mapping([
      { ownerCell: "Anna", parentName: "Kitalált Málna Anna" },
      { ownerCell: "Anci", parentName: "Kitalált Málna Anna" },
    ]);
    // Two spellings of one parent load the same values, so the rows are interchangeable.
    const same = plan(bookRows({ owner: "Anna" }, { owner: "Anci" }), map);
    assert.deepEqual(same.refused, []);
    assert.equal(same.books.length, 2);
    for (const second of [
      { owner: "Kitalált Málna Béla" },
      { owner: "Ismeretlen" },
      { owner: "Anna", description: "más" },
      { owner: "Anna", title: "CÍM" },
    ]) {
      const result = plan(bookRows({ owner: "Anna" }, second), map);
      assert.deepEqual(result.books, [], JSON.stringify(second));
      assert.deepEqual(result.refused, [
        { kind: "rows", tab: "books", rows: [3, 4], reason: "duplicate_key_rows" },
      ]);
    }
    // Two owners that are not found are still two different rows.
    assert.deepEqual(plan(bookRows({ owner: "Egy" }, { owner: "Kettő" }), map).books, []);
  });

  it("gives sorted rows the same keys and payloads", () => {
    const sheet = fixtureTables().books;
    const reversed = [...sheet].reverse().map((entry, index) => ({ ...entry, row: index + 3 }));
    const sent = (result: BookPlan) =>
      result.books.map((book) => JSON.stringify([book.sourceKey, book.payload])).sort();
    assert.deepEqual(sent(plan(reversed, fixtureMapping())), sent(plan(sheet, fixtureMapping())));
  });
});
