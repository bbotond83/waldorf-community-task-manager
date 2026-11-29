import { readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { RunFailure } from "./report.ts";

/**
 * The only way a run reads its two input files (BR180.3, NFR1.2, NFR1.3, NFR1.6). A path is never judged by its text,
 * because a file system may treat capitals and lowercase as the same and keep them as typed: files and folders are
 * compared by identity (device and file number). Nothing here writes, and no error message leaves this module.
 */
export type InputKind = "workbook" | "mapping";

export const SIZE_LIMITS: Readonly<Record<InputKind, number>> = {
  workbook: 5 * 1024 * 1024,
  mapping: 1024 * 1024,
};

export const FIXTURE_FOLDER = "tests/fixtures/fictitious";
/** The only files inside the repository a run accepts: the invented fixtures. */
export const NAMED_FIXTURES = [
  "workbook-source.json",
  "workbook.xlsx",
  "mapping.json",
  "README.md",
] as const;

export interface FileInfo {
  readonly device: bigint;
  readonly file: bigint;
  readonly size: number;
  readonly isFile: boolean;
}

/** The read-only part of the file system the gate needs. `info` follows links. */
export interface GateFs {
  realPath(path: string): string;
  info(path: string): FileInfo;
  read(path: string): Buffer;
}

export const nodeGateFs: GateFs = {
  realPath: (path) => realpathSync(path),
  info(path) {
    const stats = statSync(path, { bigint: true });
    return { device: stats.dev, file: stats.ino, size: Number(stats.size), isFile: stats.isFile() };
  },
  read: (path) => readFileSync(path),
};

/** Found from this script's own place, never from the folder the command was started in. */
export const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));

export type GateResult =
  | { readonly ok: true; readonly data: Buffer }
  | { readonly ok: false; readonly failure: RunFailure };

/** The identity of a file or folder; throws when the file system gives none. */
function identity(fs: GateFs, path: string): string {
  const info = fs.info(path);
  if (info.file === 0n) throw new Error("no identity");
  return `${info.device}:${info.file}`;
}

/** True when any folder above the resolved path is the repository root itself. */
function isInside(fs: GateFs, resolved: string, rootIdentity: string): boolean {
  let child = resolved;
  for (let parent = dirname(child); parent !== child; parent = dirname(child)) {
    if (identity(fs, parent) === rootIdentity) return true;
    child = parent;
  }
  return false;
}

function isNamedFixture(fs: GateFs, root: string, fileIdentity: string): boolean {
  return NAMED_FIXTURES.some((name) => {
    try {
      return identity(fs, join(root, FIXTURE_FOLDER, name)) === fileIdentity;
    } catch {
      return false;
    }
  });
}

/**
 * Checks one input path and reads the file once into memory. Every later step uses that copy. A path whose identity
 * cannot be read is refused.
 */
export function readInput(
  kind: InputKind,
  path: string,
  fs: GateFs = nodeGateFs,
  root: string = REPOSITORY_ROOT,
): GateResult {
  const refuse = (failure: RunFailure): GateResult => ({ ok: false, failure });
  const unreadable = () => refuse(`${kind}_unreadable`);
  try {
    const resolved = fs.realPath(resolve(path));
    const info = fs.info(resolved);
    if (!info.isFile) return unreadable();
    const fileIdentity = identity(fs, resolved);
    const rootIdentity = identity(fs, fs.realPath(resolve(root)));
    if (isInside(fs, resolved, rootIdentity) && !isNamedFixture(fs, root, fileIdentity)) {
      return refuse(`${kind}_inside_repository`);
    }
    if (info.size > SIZE_LIMITS[kind]) return refuse(`${kind}_too_large`);
    const data = fs.read(resolved);
    // The file may have grown between the check and the read.
    if (data.length > SIZE_LIMITS[kind]) return refuse(`${kind}_too_large`);
    return { ok: true, data };
  } catch {
    return unreadable();
  }
}
