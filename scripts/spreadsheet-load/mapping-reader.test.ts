import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type MappingResult, readMapping } from "./mapping-reader.ts";
import { scanKeys } from "./repeated-keys.ts";
import { stoppedReport } from "./report.ts";
import { formatReport } from "./reporter.ts";

/** Invented texts standing for the private values a mapping file holds. None may reach the output. */
const SECRET_CHILD = "Kitalált Kölyök";
const SECRET_FAMILY = "Titkos Tulipán család";
const SECRET_PARENT = "Rejtett Rozália";
const SECRETS = ["Kitalált", "Kölyök", "Titkos", "Tulipán", "Rejtett", "Rozália"];

const VALID = {
  familyByChildCell: [{ childCell: SECRET_CHILD, family: SECRET_FAMILY }],
  parentCountByFamily: [{ family: SECRET_FAMILY, count: 2 }],
  familyByParentRow: [{ row: 4, family: SECRET_FAMILY, parentName: SECRET_PARENT, childCell: "" }],
  ownerByTopic: [{ topic: "Kitalált téma", ownerKind: "group", owner: "Kitalált csoport" }],
  ownerByTodoRow: [
    { row: 7, ownerKind: "family", owner: SECRET_FAMILY, tema: "", reszfeladat: "Kitalált rész" },
  ],
  doneStatusPhrases: ["megvan"],
  bookOwnerByCell: [
    { ownerCell: "Kitalált R.", parentName: SECRET_PARENT },
    { ownerCell: "Kitalált óvoda", keepAsText: true },
  ],
};

const read = (document: unknown): MappingResult =>
  readMapping(Buffer.from(typeof document === "string" ? document : JSON.stringify(document)));

/** The failure and its printed lines, checked to hold none of the invented texts. */
function refusal(document: unknown) {
  const result = read(document);
  assert.equal(result.ok, false, "the mapping file is refused");
  if (result.ok) throw new Error("not reached");
  const output = formatReport(stoppedReport(result.failure, result.problems)).join("\n");
  for (const secret of SECRETS) {
    assert.equal(output.includes(secret), false, `${secret} in the output`);
    assert.equal(JSON.stringify(result).includes(secret), false, `${secret} in the result`);
  }
  return {
    failure: result.failure,
    problems: result.problems.map(({ table, position, reason }) => [table, position, reason]),
  };
}

describe("the mapping reader's shape", () => {
  it("reads every table as a list in written order, accented text unchanged", () => {
    const result = read(VALID);
    assert.deepEqual(result, { ok: true, mapping: VALID });
  });

  it("gives an empty list for each optional table left out, and ignores a byte order mark", () => {
    const { familyByChildCell, parentCountByFamily, ownerByTopic } = VALID;
    const result = read(
      `${String.fromCharCode(0xfeff)}${JSON.stringify({ familyByChildCell, parentCountByFamily, ownerByTopic })}`,
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(
      [
        result.mapping.familyByParentRow,
        result.mapping.ownerByTodoRow,
        result.mapping.doneStatusPhrases,
        result.mapping.bookOwnerByCell,
      ],
      [[], [], [], []],
    );
  });

  it("reports a bad entry by its table and position only: wrong types, missing and unknown fields", () => {
    const found = refusal({
      ...VALID,
      familyByChildCell: [
        VALID.familyByChildCell[0],
        { childCell: SECRET_CHILD, family: 5 },
        { childCell: SECRET_CHILD },
        { childCell: SECRET_CHILD, family: SECRET_FAMILY, [SECRET_PARENT]: true },
      ],
      parentCountByFamily: [{ family: SECRET_FAMILY, count: "2" }],
      familyByParentRow: [{ ...VALID.familyByParentRow[0], row: 0 }],
      ownerByTopic: [{ topic: SECRET_CHILD, ownerKind: SECRET_PARENT, owner: SECRET_FAMILY }],
      doneStatusPhrases: ["  "],
      bookOwnerByCell: [
        { ownerCell: SECRET_PARENT, keepAsText: false },
        { ownerCell: SECRET_PARENT, keepAsText: true, parentName: SECRET_PARENT },
      ],
    });
    assert.equal(found.failure, "mapping_invalid");
    assert.deepEqual(found.problems, [
      ["familyByChildCell", 2, "mapping_invalid"],
      ["familyByChildCell", 3, "mapping_invalid"],
      ["familyByChildCell", 4, "mapping_invalid"],
      ["parentCountByFamily", 1, "mapping_invalid"],
      ["familyByParentRow", 1, "mapping_invalid"],
      ["ownerByTopic", 1, "mapping_invalid"],
      ["doneStatusPhrases", 1, "mapping_invalid"],
      ["bookOwnerByCell", 1, "mapping_invalid"],
      ["bookOwnerByCell", 2, "mapping_invalid"],
    ]);
  });

  it("refuses a table written as an object keyed by private text, without repeating a key", () => {
    const found = refusal({ ...VALID, familyByChildCell: { [SECRET_CHILD]: SECRET_FAMILY } });
    assert.deepEqual(found.problems, [["familyByChildCell", undefined, "mapping_invalid"]]);
  });

  it("stops on a misplaced top-level key, giving its written position even for a number-like key", () => {
    const text = JSON.stringify(VALID).replace(
      '{"familyByChildCell"',
      `{${JSON.stringify(SECRET_CHILD)}:1,"2024":${JSON.stringify(SECRET_FAMILY)},"familyByChildCell"`,
    );
    assert.deepEqual(refusal(text).problems, [
      ["top_level", 1, "mapping_unknown_key"],
      ["top_level", 2, "mapping_unknown_key"],
    ]);
  });

  it("names each required table that is missing", () => {
    assert.deepEqual(refusal({}).problems, [
      ["familyByChildCell", undefined, "mapping_missing_table"],
      ["parentCountByFamily", undefined, "mapping_missing_table"],
      ["ownerByTopic", undefined, "mapping_missing_table"],
    ]);
  });

  it("answers only a fixed code for text that is not JSON, not UTF-8 or not an object", () => {
    assert.deepEqual(refusal(`{"familyByChildCell": ${SECRET_PARENT}`), {
      failure: "mapping_unreadable",
      problems: [],
    });
    assert.deepEqual(readMapping(Buffer.from([0x7b, 0xc3, 0x28, 0x7d])), {
      ok: false,
      failure: "mapping_unreadable",
      problems: [],
    });
    for (const document of [[SECRET_PARENT], JSON.stringify(SECRET_PARENT), "null"]) {
      assert.deepEqual(refusal(document), { failure: "mapping_invalid", problems: [] });
    }
  });
});

describe("the mapping reader's repeated keys and entries", () => {
  const withTables = (tables: string) => `{"parentCountByFamily":[],"ownerByTopic":[],${tables}}`;

  it("stops on a property written twice in one entry, which the standard reader would drop", () => {
    const text = withTables(
      `"familyByChildCell":[{"childCell":"a","family":"b"},{"childCell":${JSON.stringify(SECRET_CHILD)},"family":"b","fam\\u0069ly":${JSON.stringify(SECRET_FAMILY)}}]`,
    );
    assert.deepEqual(refusal(text), {
      failure: "mapping_repeated_key",
      problems: [["familyByChildCell", 2, "mapping_repeated_key"]],
    });
  });

  it("stops on a table written twice and on a repeat under an unknown key, never printing that key", () => {
    const secretKey = JSON.stringify(SECRET_PARENT);
    const text = withTables(
      `"familyByChildCell":[],"familyByChildCell":[],${secretKey}:[{"x":{${secretKey}:1,${secretKey}:2}}],${secretKey}:3`,
    );
    assert.deepEqual(refusal(text).problems, [
      ["familyByChildCell", undefined, "mapping_repeated_key"],
      ["top_level", 4, "mapping_repeated_key"],
    ]);
  });

  it("is not misled by brackets, commas, colons and quotes inside values, or by equal keys in two entries", () => {
    const tricky = 'a "quoted", {braced}: [value] \\';
    const entries = [
      { childCell: tricky, family: "one" },
      { childCell: "two", family: tricky },
    ];
    const text = JSON.stringify({ ...VALID, familyByChildCell: entries });
    assert.deepEqual(scanKeys(text).repeated, []);
    assert.deepEqual(scanKeys(text).topKeys, Object.keys(VALID));
    assert.equal(read(text).ok, true);
  });

  it("stops on two entries that say the same thing in comparison form, giving both positions", () => {
    const found = refusal({
      ...VALID,
      familyByChildCell: [
        { childCell: SECRET_CHILD, family: "egy" },
        { childCell: "Kitalált Másik", family: "kettő" },
        { childCell: `  ${SECRET_CHILD.toUpperCase().normalize("NFD")} `, family: "három" },
      ],
      parentCountByFamily: [
        { family: SECRET_FAMILY, count: 1 },
        // A non-breaking space and a line break count as one space.
        { family: SECRET_FAMILY.replace(" ", `${String.fromCharCode(0x00a0)}\n`), count: 2 },
      ],
      doneStatusPhrases: ["Megvan", "megvan "],
      bookOwnerByCell: [
        { ownerCell: SECRET_PARENT, parentName: SECRET_PARENT },
        { ownerCell: SECRET_PARENT.toLowerCase(), keepAsText: true },
      ],
    });
    assert.equal(found.failure, "mapping_repeated_entry");
    assert.deepEqual(
      found.problems.map(([table, position]) => `${table} ${position}`),
      [
        "familyByChildCell 1",
        "familyByChildCell 3",
        "parentCountByFamily 1",
        "parentCountByFamily 2",
        "doneStatusPhrases 1",
        "doneStatusPhrases 2",
        "bookOwnerByCell 1",
        "bookOwnerByCell 2",
      ],
    );
  });

  it("treats two owners of one topic, or of one to-do row, as a repeat", () => {
    const [topic] = VALID.ownerByTopic;
    const [row] = VALID.ownerByTodoRow;
    const found = refusal({
      ...VALID,
      ownerByTopic: [topic, { ...topic, topic: ` ${topic!.topic.toUpperCase()}`, owner: "más" }],
      ownerByTodoRow: [row, { ...row, owner: "más" }],
    });
    assert.equal(found.failure, "mapping_repeated_entry");
    assert.deepEqual(found.problems, [
      ["ownerByTopic", 1, "mapping_repeated_entry"],
      ["ownerByTopic", 2, "mapping_repeated_entry"],
      ["ownerByTodoRow", 1, "mapping_repeated_entry"],
      ["ownerByTodoRow", 2, "mapping_repeated_entry"],
    ]);
  });

  it("treats two row overrides of one row as a repeat, and keeps accents apart", () => {
    const found = refusal({
      ...VALID,
      familyByParentRow: [
        VALID.familyByParentRow[0],
        { ...VALID.familyByParentRow[0], family: "más" },
      ],
    });
    assert.deepEqual(found.problems, [
      ["familyByParentRow", 1, "mapping_repeated_entry"],
      ["familyByParentRow", 2, "mapping_repeated_entry"],
    ]);
    assert.equal(
      read({
        ...VALID,
        familyByChildCell: [
          { childCell: "Őz", family: "a" },
          { childCell: "Oz", family: "b" },
        ],
      }).ok,
      true,
    );
  });
});
