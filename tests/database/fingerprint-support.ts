import { createHash, createHmac } from "node:crypto";

/**
 * The invented fingerprint key of the database tests (U2, BR1.1 to BR1.3). It is made up for the tests, is never a real
 * key and is never written to any settings file. Every test that saves or checks fingerprints uses it, so the check
 * value the first call stores in a test schema is always this one.
 */
export const TEST_FINGERPRINT_KEY = "0123456789abcdef".repeat(4);
/** A second invented key, for the "different key" cases. */
export const OTHER_FINGERPRINT_KEY = "fedcba9876543210".repeat(4);

const hmac = (key: string, text: string) =>
  createHmac("sha256", Buffer.from(key, "hex")).update(text, "utf8").digest("hex");

/** The same comparison form as the load (Unicode NFC, one space, trimmed, Hungarian lower case). */
const comparisonForm = (name: string) =>
  name.normalize("NFC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("hu-HU");

export const checkValueOf = (key = TEST_FINGERPRINT_KEY) =>
  hmac(key, "family-fingerprint-key-check:v1");
export const TEST_CHECK_VALUE = checkValueOf();
export const OTHER_CHECK_VALUE = checkValueOf(OTHER_FINGERPRINT_KEY);

/** The keyed fingerprint of a family name (BR1.1). */
export const fingerprintOf = (name: string, key = TEST_FINGERPRINT_KEY) =>
  hmac(key, comparisonForm(name));

/** The load key of a family name (BR2.2). */
export const familySourceKey = (name: string, key = TEST_FINGERPRINT_KEY) =>
  `u15:family:${fingerprintOf(name, key)}`;

/**
 * The two values every anonymise-or-delete run sends since U2 (BR1.4, BR3.1): the check value and the fingerprint of
 * the family's current name. Tests written before U2 do not look at the blocked names, so one invented name serves.
 */
export const RUN_KEY_VALUES = [
  TEST_CHECK_VALUE,
  fingerprintOf("Kitalált futtatott család"),
] as const;

/**
 * The tests written before U2 name their family keys with short labels ("u15:family:a"). The database now takes only
 * the keyed form, so such a label is turned into a stable key of the right form; a key already in that form is kept.
 */
export function asFamilySourceKey(source: string | null): string | null {
  if (source === null || /^u15:family:[0-9a-f]{64}$/.test(source)) return source;
  return `u15:family:${createHash("sha256").update(source, "utf8").digest("hex")}`;
}
