import assert from "node:assert/strict";
import { inspect } from "node:util";
import test from "node:test";
import {
  comparisonForm,
  familyFingerprint,
  FINGERPRINT_KEY_SETTING,
  FingerprintKey,
  keyCheckValue,
  readFingerprintKey,
  singleLine,
} from "./family-fingerprint.ts";

/** Invented keys for tests only; never a real one. */
const KEY_HEX = "0123456789abcdef".repeat(4);
const OTHER_HEX = "fedcba9876543210".repeat(4);

function keyOf(value: string | undefined): FingerprintKey {
  const result = readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: value });
  assert.ok(result.ok, "a usable test key");
  return result.key;
}

test("the same name under the same key gives the same fingerprint, in any spelling of white space and case", () => {
  const key = keyOf(KEY_HEX);
  const fingerprint = familyFingerprint(key, "Kitalált Málna család");
  assert.match(fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(familyFingerprint(key, "Kitalált Málna család"), fingerprint);
  assert.equal(familyFingerprint(key, "  KITALÁLT\tmálna \n CSALÁD "), fingerprint);
  assert.equal(familyFingerprint(keyOf(KEY_HEX), "kitalált málna család"), fingerprint);
  // Accents are kept: another letter is another name.
  assert.notEqual(familyFingerprint(key, "Kitalalt Malna csalad"), fingerprint);
});

test("another key gives another fingerprint and another check value", () => {
  const key = keyOf(KEY_HEX);
  const other = keyOf(OTHER_HEX);
  assert.notEqual(familyFingerprint(other, "a"), familyFingerprint(key, "a"));
  assert.notEqual(keyCheckValue(other), keyCheckValue(key));
  assert.match(keyCheckValue(key), /^[0-9a-f]{64}$/);
});

test("upper-case hex is the same key as lower-case, and surrounding white space is ignored", () => {
  assert.equal(keyCheckValue(keyOf(KEY_HEX.toUpperCase())), keyCheckValue(keyOf(KEY_HEX)));
  assert.equal(keyCheckValue(keyOf(` ${KEY_HEX}\n`)), keyCheckValue(keyOf(KEY_HEX)));
});

test("a missing, short, long, non-hex or base64 key counts as missing, and the answer never holds the value", () => {
  const base64 = Buffer.from(KEY_HEX, "hex").toString("base64");
  for (const value of [
    undefined,
    "",
    "   ",
    KEY_HEX.slice(1),
    `${KEY_HEX}0`,
    `${KEY_HEX.slice(1)}g`,
    base64,
  ]) {
    const result = readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: value });
    assert.deepEqual(result, { ok: false, code: "FINGERPRINT_KEY_MISSING" });
    if (value?.trim()) assert.equal(JSON.stringify(result).includes(value.trim()), false);
  }
  assert.deepEqual(readFingerprintKey({}), { ok: false, code: "FINGERPRINT_KEY_MISSING" });
});

test("the key never turns into its own text when written out", () => {
  const result = readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: KEY_HEX });
  for (const shown of [
    JSON.stringify(result),
    String(keyOf(KEY_HEX)),
    `${keyOf(KEY_HEX)}`,
    inspect(result, { depth: 5, showHidden: true }),
    inspect(keyOf(KEY_HEX)),
  ]) {
    assert.equal(shown.includes(KEY_HEX), false, shown);
    assert.equal(shown.toLowerCase().includes("0123456789abcdef"), false, shown);
  }
  assert.equal(String(keyOf(KEY_HEX)), "[fingerprint key]");
});

test("the comparison form is unchanged: NFC, one space, trimmed, Hungarian lower case", () => {
  const decomposed = "á"; // "á" as two code points
  assert.equal(comparisonForm(`  ${decomposed}  B\n\tC `), "á b c");
  assert.equal(singleLine(`  ${decomposed}  B\n\tC `), "á B C");
  assert.equal(comparisonForm("KITALÁLT ŐZ ÜGY"), "kitalált őz ügy");
});
