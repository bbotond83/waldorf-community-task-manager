import { createHmac } from "node:crypto";

/**
 * The keyed family-name fingerprint (data safety U2, FR3; BR1.1 to BR1.3; security-design.md S1, P3). One module for the
 * spreadsheet load and the app server, so both read the key the same way and compare names in the same form.
 *
 * The key is a local setting, `FAMILY_FINGERPRINT_KEY`: exactly 64 hexadecimal characters (32 random bytes). It is never
 * sent to the database, logged, shown or serialised; only the fingerprints and the check value leave this module.
 */
export const FINGERPRINT_KEY_SETTING = "FAMILY_FINGERPRINT_KEY";

/** The fixed label whose keyed hash is the check value the database keeps (BR1.3). */
const CHECK_LABEL = "family-fingerprint-key-check:v1";

const KEY_FORMAT = /^[0-9a-fA-F]{64}$/;

/** The key's bytes, decoded once. Holds no text form of the key, and turns into nothing when written out. */
export class FingerprintKey {
  readonly #bytes: Buffer;

  constructor(bytes: Buffer) {
    this.#bytes = Buffer.from(bytes);
  }

  hmacHex(text: string): string {
    return createHmac("sha256", this.#bytes).update(text, "utf8").digest("hex");
  }

  toJSON(): string {
    return "[fingerprint key]";
  }

  toString(): string {
    return "[fingerprint key]";
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return "[fingerprint key]";
  }
}

export type FingerprintKeyResult =
  | { readonly ok: true; readonly key: FingerprintKey }
  | { readonly ok: false; readonly code: "FINGERPRINT_KEY_MISSING" };

/**
 * Reads the key from the settings. Anything but exactly 64 hexadecimal characters after trimming (missing, shorter,
 * longer, another character, base64) counts as missing. The answer never holds the value.
 */
export function readFingerprintKey(
  environment: Readonly<Record<string, string | undefined>>,
): FingerprintKeyResult {
  const value = environment[FINGERPRINT_KEY_SETTING]?.trim() ?? "";
  if (!KEY_FORMAT.test(value)) return { ok: false, code: "FINGERPRINT_KEY_MISSING" };
  return { ok: true, key: new FingerprintKey(Buffer.from(value, "hex")) };
}

/** A sent single-line value: Unicode NFC, every run of white space as one space, trimmed. */
export function singleLine(value: string): string {
  return value.normalize("NFC").replace(/\s+/gu, " ").trim();
}

/**
 * The form two texts are compared in: Unicode NFC, every run of white space (line breaks too) as one space, trimmed,
 * lowercased with the Hungarian locale. Accents are kept. The database's `migration_comparison_name` does the same.
 */
export function comparisonForm(value: string): string {
  return singleLine(value).toLocaleLowerCase("hu-HU");
}

/** The fingerprint of a family name (BR1.1): HMAC-SHA256 over its comparison form, as lower-case hex. */
export function familyFingerprint(key: FingerprintKey, name: string): string {
  return key.hmacHex(comparisonForm(name));
}

/** The check value the database keeps for this key (BR1.3). */
export function keyCheckValue(key: FingerprintKey): string {
  return key.hmacHex(CHECK_LABEL);
}
