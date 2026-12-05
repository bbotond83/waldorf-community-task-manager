import { randomBytes } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { FINGERPRINT_KEY_SETTING, readFingerprintKey } from "../../src/data/family-fingerprint.ts";
import {
  type Log,
  parseArguments,
  parseEnvFile,
  PUBLIC_ENV_FILE,
  runAsCommand,
} from "../db/common.ts";

/**
 * `npm run fingerprint-key:create` (data safety U2, BR1.2; security-design.md S1, S3): writes a new random fingerprint
 * key into the git-ignored local settings file, only when no key is there. The key is never printed.
 */
export const CREATE_HELP = `Usage: npm run fingerprint-key:create

Writes a new random family fingerprint key (${FINGERPRINT_KEY_SETTING}) into ${PUBLIC_ENV_FILE},
only when that file holds no key yet. The key is never printed. Keep a private copy of it in your
password manager: without the same key, earlier blocks of removed families stop matching.`;

export interface CreateKeyDeps {
  readFile: (path: string) => string | undefined;
  writeSecretFile: (path: string, content: string) => void;
  randomHex: () => string;
  log: Log;
}

export function defaultCreateKeyDeps(): CreateKeyDeps {
  return {
    readFile: (path) => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return undefined;
      }
    },
    writeSecretFile: (path, content) => {
      writeFileSync(path, content, { mode: 0o600 });
      chmodSync(path, 0o600);
    },
    randomHex: () => randomBytes(32).toString("hex"),
    log: (line) => console.log(line),
  };
}

export function createKey(argv: readonly string[], deps: CreateKeyDeps): number {
  if (parseArguments(argv).flags.has("help")) {
    deps.log(CREATE_HELP);
    return 0;
  }
  const text = deps.readFile(PUBLIC_ENV_FILE) ?? "";
  const existing = parseEnvFile(text)[FINGERPRINT_KEY_SETTING];
  if (existing !== undefined && existing.trim() !== "") {
    if (readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: existing }).ok) {
      deps.log(`${PUBLIC_ENV_FILE} already holds a fingerprint key; nothing was changed.`);
      return 0;
    }
    deps.log(
      `FAILED step=check-existing: ${PUBLIC_ENV_FILE} holds a ${FINGERPRINT_KEY_SETTING} that is not 64 hexadecimal ` +
        "characters; nothing was changed. Put back the key from your password manager.",
    );
    return 1;
  }
  const key = deps.randomHex();
  if (!readFingerprintKey({ [FINGERPRINT_KEY_SETTING]: key }).ok) {
    deps.log(
      "FAILED step=generate: the new key was not 64 hexadecimal characters; nothing was changed.",
    );
    return 1;
  }
  const separator = text === "" || text.endsWith("\n") ? "" : "\n";
  deps.writeSecretFile(PUBLIC_ENV_FILE, `${text}${separator}${FINGERPRINT_KEY_SETTING}=${key}\n`);
  deps.log(
    `A new fingerprint key was written to ${PUBLIC_ENV_FILE} (not shown here). Copy it into your password ` +
      "manager now: if it is lost, earlier blocks of removed families stop matching.",
  );
  return 0;
}

await runAsCommand(import.meta, async () =>
  createKey(process.argv.slice(2), defaultCreateKeyDeps()),
);
