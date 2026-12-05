import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FingerprintKey } from "../../src/data/family-fingerprint.ts";
import {
  byCodePoint,
  bookKey,
  familyKey,
  firstSpelling,
  numberRows,
  todoKey,
} from "./source-keys.ts";
import {
  cellPhone,
  cellText,
  comparisonForm,
  multiLine,
  singleLine,
  tidyEmail,
  tidyPhone,
} from "./tidy.ts";
import type { Cell } from "./workbook-reader.ts";

/** An invented fingerprint key for tests only; never a real one. */
const TEST_KEY = new FingerprintKey(Buffer.from("0123456789abcdef".repeat(4), "hex"));
const NBSP = String.fromCharCode(0xa0);
const text = (value: string): Cell => ({ type: "text", value });
const numberCell = (value: number, shown?: string): Cell => ({
  type: "number",
  value,
  ...(shown === undefined ? {} : { shown }),
});

describe("how values are tidied", () => {
  it("makes a single line, keeps the lines of a multi-line value and lowercases an email", () => {
    const decomposed = "Árvíz";
    assert.equal(singleLine(`  ${decomposed}${NBSP}\n\t kert  `), "Árvíz kert");
    assert.equal(multiLine("  első \r\n második\r  harmadik \n"), "első \n második\n  harmadik");
    assert.equal(tidyEmail("  Kitalalt.Anna@Example.TEST "), "kitalalt.anna@example.test");
    assert.equal(comparisonForm(" ŐSZI \n KERT "), "őszi kert");
    assert.notEqual(comparisonForm("kert"), comparisonForm("kért"), "accents are kept");
  });

  it("turns the common phone separators into one space", () => {
    assert.equal(tidyPhone("06 30/123-4567"), "06 30 123-4567");
    assert.equal(tidyPhone(`(06)${NBSP}30.123.4567`), "06 30 123 4567");
    assert.equal(tidyPhone("[06] 30 / 123 4567"), "06 30 123 4567");
  });

  it("takes a phone from a text cell, and from a number only if the sheet shows how it starts", () => {
    assert.deepEqual(cellPhone(text("+36 30 111 2222")), { ok: true, phone: "+36 30 111 2222" });
    assert.deepEqual(cellPhone(numberCell(6301234567, "06301234567")), {
      ok: true,
      phone: "06301234567",
    });
    assert.deepEqual(cellPhone(numberCell(36301112222, "+36301112222")), {
      ok: true,
      phone: "+36301112222",
    });
    assert.deepEqual(cellPhone(undefined), { ok: true, phone: "" });
    for (const lost of [
      numberCell(6301234567, "6301234567"),
      numberCell(36301112222, "3.63E+10"),
      numberCell(6301234567),
    ]) {
      assert.deepEqual(cellPhone(lost), { ok: false, reason: "phone_leading_digit_lost" });
    }
  });

  it("refuses two numbers in one cell, an error cell and a yes-or-no cell", () => {
    for (const cell of [
      text("+36 30 111 2222 +36 20 333 4444"),
      text("06 30 123 4567 06 30 123 4567"),
      { type: "error", value: "#REF!" } as Cell,
      { type: "boolean", value: true } as Cell,
    ]) {
      assert.deepEqual(cellPhone(cell), { ok: false, reason: "invalid" });
    }
  });

  it("gives the text of a cell: what the sheet shows for a number, nothing for an error", () => {
    assert.equal(cellText(undefined), "");
    assert.equal(cellText(numberCell(1984, "1984")), "1984");
    assert.equal(cellText({ type: "number", value: 46130, day: "2026-04-18" }), "2026-04-18");
    assert.equal(cellText(numberCell(7)), "7");
    assert.equal(cellText({ type: "error", value: "#N/A" }), null);
  });
});

describe("source keys and duplicate rows", () => {
  it("builds each key from the comparison forms of its cells, in a fixed format", () => {
    assert.equal(
      familyKey("Kitalált  Málna CSALÁD", TEST_KEY),
      familyKey("kitalált málna család", TEST_KEY),
    );
    assert.match(familyKey("a", TEST_KEY), /^u15:family:[0-9a-f]{64}$/);
    // Data safety U2 (BR1.1): a fixed expectation, the HMAC-SHA256 of "a" under the invented test key, worked out
    // outside this code. The format must not change after a load.
    assert.equal(
      familyKey("A", TEST_KEY),
      "u15:family:dc5271847da18d18856264e6c2114b892c675a56215a4776d348771c6ff966a7",
    );
    const otherKey = new FingerprintKey(Buffer.from("fedcba9876543210".repeat(4), "hex"));
    assert.notEqual(familyKey("a", otherKey), familyKey("a", TEST_KEY), "another key, another key");
    assert.match(todoKey("téma", "rész", 2), /^u15:todo:[0-9a-f]{64}:2$/);
    assert.match(bookKey("cím", "szerző", 1), /^u15:book:[0-9a-f]{64}:1$/);
    assert.notEqual(todoKey("ab", "c", 1), todoKey("a", "bc", 1), "the cells stay apart");
  });

  it("orders by code point and picks the first spelling", () => {
    assert.deepEqual(["b", "a", "Á", "A", "ab"].sort(byCodePoint), ["A", "a", "ab", "b", "Á"]);
    // A character outside the first 65536 sorts after every one inside it.
    assert.ok(byCodePoint("\u{1F600}", "Ａ") > 0);
    assert.equal(firstSpelling(["kitalált", "Kitalált", "KITALÁLT"]), "KITALÁLT");
    assert.equal(firstSpelling([]), "");
  });

  it("numbers identical rows and refuses every row of a key whose rows differ", () => {
    const row = (number: number, shared: string, loaded: string) => ({
      row: number,
      shared,
      loaded,
    });
    const result = numberRows([
      row(2, "x", "same"),
      row(3, "y", "one"),
      row(4, "x", "same"),
      row(5, "y", "other"),
      row(6, "z", "alone"),
    ]);
    assert.deepEqual(
      result.numbered.map((entry) => [entry.row, entry.n]),
      [
        [2, 1],
        [4, 2],
        [6, 1],
      ],
    );
    assert.deepEqual(result.differing, [[3, 5]]);
  });
});
