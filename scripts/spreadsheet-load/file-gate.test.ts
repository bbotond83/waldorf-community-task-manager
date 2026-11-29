import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import {
  type FileInfo,
  FIXTURE_FOLDER,
  type GateFs,
  nodeGateFs,
  readInput,
  REPOSITORY_ROOT,
  SIZE_LIMITS,
} from "./file-gate.ts";

/** A repository file no run may read as its input. */
const REPOSITORY_FILE = join(REPOSITORY_ROOT, "package.json");

/** Runs a check in a temporary folder of its own, which is removed afterwards. */
function inTemporaryFolder(check: (folder: string) => void): void {
  const folder = mkdtempSync(join(tmpdir(), "u15-gate-"));
  try {
    check(realpathSync(folder));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const failureOf = (result: ReturnType<typeof readInput>) => (result.ok ? "read" : result.failure);

/** Does this file system treat the repository file's capitalised path as the same file? */
function ignoresCapitals(): boolean {
  try {
    return (
      statSync(join(REPOSITORY_ROOT.toUpperCase(), "PACKAGE.JSON")).ino ===
      statSync(REPOSITORY_FILE).ino
    );
  } catch {
    return false;
  }
}

/** A made-up file system: each path has an identity number; paths are looked up exactly. */
function fakeFs(
  identities: Record<string, bigint>,
  { size = 3, data = Buffer.from("abc"), reads = [] as string[] } = {},
): GateFs {
  return {
    realPath: (path) => path,
    info(path): FileInfo {
      const file = identities[path];
      if (file === undefined) throw new Error(`unknown ${path}`);
      return { device: 1n, file, size, isFile: path.endsWith(".xlsx") };
    },
    read(path) {
      reads.push(path);
      return data;
    },
  };
}

describe("the file gate and the repository", () => {
  it("refuses a file inside the repository, by its full path and by a relative one", () => {
    assert.equal(failureOf(readInput("workbook", REPOSITORY_FILE)), "workbook_inside_repository");
    assert.equal(
      failureOf(readInput("mapping", relative(process.cwd(), REPOSITORY_FILE))),
      "mapping_inside_repository",
    );
    assert.equal(
      failureOf(readInput("mapping", join(REPOSITORY_ROOT, "scripts", "..", "package.json"))),
      "mapping_inside_repository",
    );
  });

  it("refuses a link outside the repository that points to a file or a folder inside it", () => {
    inTemporaryFolder((folder) => {
      symlinkSync(REPOSITORY_FILE, join(folder, "link.xlsx"));
      symlinkSync(join(REPOSITORY_ROOT, "scripts"), join(folder, "linked-folder"));
      for (const path of [
        join(folder, "link.xlsx"),
        join(folder, "linked-folder", "spreadsheet-load", "file-gate.ts"),
      ]) {
        assert.equal(failureOf(readInput("workbook", path)), "workbook_inside_repository");
      }
    });
  });

  it(
    "refuses a differently capitalised repository path where the file system ignores capitals",
    { skip: !ignoresCapitals() },
    () => {
      const path = join(REPOSITORY_ROOT.toUpperCase(), "PACKAGE.JSON");
      assert.equal(failureOf(readInput("workbook", path)), "workbook_inside_repository");
    },
  );

  it("judges folders by identity, not by their text (made-up file system, runs everywhere)", () => {
    const reads: string[] = [];
    const fs = fakeFs(
      { "/home/REPO/book.xlsx": 30n, "/home/REPO": 10n, "/home/repo": 10n, "/home": 2n, "/": 1n },
      { reads },
    );
    assert.equal(
      failureOf(readInput("workbook", "/home/REPO/book.xlsx", fs, "/home/repo")),
      "workbook_inside_repository",
    );
    assert.deepEqual(reads, [], "a refused file is never read");
  });

  it("refuses a file whose identity, or whose folder's identity, cannot be read", () => {
    const withoutIdentity = fakeFs({ "/x/book.xlsx": 0n, "/x": 3n, "/": 1n, "/repo": 10n });
    const unknownFolder = fakeFs({ "/x/y/book.xlsx": 30n, "/x/y": 4n, "/": 1n, "/repo": 10n });
    assert.equal(
      failureOf(readInput("workbook", "/x/book.xlsx", withoutIdentity, "/repo")),
      "workbook_unreadable",
    );
    assert.equal(
      failureOf(readInput("workbook", "/x/y/book.xlsx", unknownFolder, "/repo")),
      "workbook_unreadable",
    );
  });

  it("accepts only the named fixture files inside a repository, and refuses an unlisted file beside them", () => {
    inTemporaryFolder((root) => {
      const fixtures = join(root, FIXTURE_FOLDER);
      mkdirSync(fixtures, { recursive: true });
      writeFileSync(join(fixtures, "mapping.json"), "{}");
      writeFileSync(join(fixtures, "other.json"), "{}");
      writeFileSync(join(root, "mapping.json"), "{}");
      const gate = (path: string) => failureOf(readInput("mapping", path, nodeGateFs, root));
      assert.equal(gate(join(fixtures, "mapping.json")), "read");
      assert.equal(gate(join(fixtures, "other.json")), "mapping_inside_repository");
      assert.equal(gate(join(root, "mapping.json")), "mapping_inside_repository");
    });
  });
});

describe("the file gate's reading", () => {
  it("reads a file outside the repository once and writes nothing", () => {
    inTemporaryFolder((folder) => {
      const path = join(folder, "input.json");
      writeFileSync(path, "tartalom");
      const reads: string[] = [];
      const counting: GateFs = {
        ...nodeGateFs,
        read: (target) => {
          reads.push(target);
          return nodeGateFs.read(target);
        },
      };
      const result = readInput("mapping", path, counting);
      assert.equal(result.ok && result.data.toString("utf8"), "tartalom");
      assert.deepEqual(reads, [path]);
      assert.deepEqual(readdirSync(folder), ["input.json"]);
    });
  });

  it("accepts a file at its size limit and refuses one byte more, for each input", () => {
    inTemporaryFolder((folder) => {
      for (const kind of ["workbook", "mapping"] as const) {
        const path = join(folder, kind);
        writeFileSync(path, Buffer.alloc(SIZE_LIMITS[kind]));
        assert.equal(failureOf(readInput(kind, path)), "read");
        writeFileSync(path, Buffer.alloc(SIZE_LIMITS[kind] + 1));
        assert.equal(failureOf(readInput(kind, path)), `${kind}_too_large`);
      }
    });
    assert.deepEqual(SIZE_LIMITS, { workbook: 5_242_880, mapping: 1_048_576 });
  });

  it("refuses a file that grew between the size check and the read", () => {
    const fs = fakeFs(
      { "/x/book.xlsx": 30n, "/x": 3n, "/": 1n, "/repo": 10n },
      { data: Buffer.alloc(SIZE_LIMITS.workbook + 1) },
    );
    assert.equal(
      failureOf(readInput("workbook", "/x/book.xlsx", fs, "/repo")),
      "workbook_too_large",
    );
  });

  it("answers only a fixed code for a missing file, a folder and a failing read", () => {
    inTemporaryFolder((folder) => {
      const path = join(folder, "Kitalált Név.json");
      const failing: GateFs = {
        ...nodeGateFs,
        read: () => {
          throw new Error("Kitalált Név");
        },
      };
      writeFileSync(join(folder, "present.json"), "{}");
      for (const result of [
        readInput("mapping", path),
        readInput("mapping", folder),
        readInput("mapping", join(folder, "present.json"), failing),
      ]) {
        assert.deepEqual(result, { ok: false, failure: "mapping_unreadable" });
      }
    });
  });
});
