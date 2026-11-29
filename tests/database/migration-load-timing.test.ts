import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { TABS } from "../../scripts/spreadsheet-load/layout.ts";
import { buildWorkbook, type CellSpec } from "../../scripts/spreadsheet-load/test-workbook.ts";
import { openDirectoryDatabase } from "./directory-support.ts";
import { prepareOneCommunity, RUN_SCHEMA, runLoad } from "./migration-run-support.ts";
import { rowCount } from "./migration-support.ts";
import { report } from "./stack-support.ts";

/**
 * How long a run of about the real size takes (U15; NFR6.5): 20 families, 200 to-do rows and 100 books, all generated
 * here and invented. The time is reported; there is no time limit.
 */
const FAMILIES = 20;
const TASKS = 200;
const BOOKS = 100;

const numbered = (count: number) => Array.from({ length: count }, (_, index) => index + 1);
const sheet = (name: string, columns: object, rows: CellSpec[][]) => ({
  name,
  rows: [Object.values(columns) as string[], ...rows],
});

describe(`the timed run of the one-off load in ${RUN_SCHEMA}`, () => {
  let db: pg.Client;
  let folder: string;

  before(async () => {
    db = await openDirectoryDatabase(RUN_SCHEMA);
    await prepareOneCommunity(db);
    folder = mkdtempSync(join(tmpdir(), "u15-timing-"));
  });

  after(async () => {
    if (folder) rmSync(folder, { recursive: true, force: true });
    await db?.end();
  });

  it(`loads ${FAMILIES} families, ${TASKS} to-do rows and ${BOOKS} books and reports the time`, async () => {
    const workbook = join(folder, "w.xlsx");
    const mapping = join(folder, "m.json");
    writeFileSync(
      workbook,
      buildWorkbook({
        sheets: [
          sheet(
            TABS.families.name,
            TABS.families.columns,
            numbered(FAMILIES).map((n) => [
              `Mért Szülő ${n}`,
              `Mért Gyerek ${n}`,
              "",
              `mert.szulo.${n}@example.test`,
            ]),
          ),
          sheet(
            TABS.todo.name,
            TABS.todo.columns,
            numbered(TASKS).map((n) => [`Mért téma ${n % FAMILIES}`, "", 2, `Mért feladat ${n}`]),
          ),
          sheet(
            TABS.books.name,
            TABS.books.columns,
            numbered(BOOKS).map((n) => [
              `Mért könyv ${n}`,
              "Mért Szerző",
              "",
              `Mért Szülő ${(n % FAMILIES) + 1}`,
            ]),
          ),
        ],
      }),
    );
    writeFileSync(
      mapping,
      JSON.stringify({
        familyByChildCell: numbered(FAMILIES).map((n) => ({
          childCell: `Mért Gyerek ${n}`,
          family: `Mért család ${n}`,
        })),
        parentCountByFamily: numbered(FAMILIES).map((n) => ({
          family: `Mért család ${n}`,
          count: 1,
        })),
        ownerByTopic: numbered(FAMILIES).map((n) => ({
          topic: `Mért téma ${n - 1}`,
          ownerKind: "family",
          owner: `Mért család ${n}`,
        })),
      }),
    );

    const started = performance.now();
    const result = await runLoad(workbook, mapping);
    const seconds = (performance.now() - started) / 1000;
    report(
      `TIMING one-off load of ${FAMILIES} families, ${TASKS} to-do rows and ${BOOKS} books ${seconds.toFixed(2)} s (reported only)`,
    );

    assert.equal(result.code, 0, result.lines.join("\n"));
    assert.deepEqual(
      [
        await rowCount(db, "families"),
        await rowCount(db, "todo_tasks"),
        await rowCount(db, "books"),
      ],
      [FAMILIES, TASKS, BOOKS],
    );
  });
});
