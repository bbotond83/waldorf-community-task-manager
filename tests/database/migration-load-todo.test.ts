import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  openDirectoryDatabase,
  ORGANIZATION,
  OTHER_ORGANIZATION,
} from "./directory-support.ts";
import {
  afterWaiting,
  assertServiceOnly,
  loadAs,
  removalCall,
  rowCount,
  serviceCallAndHold,
} from "./migration-support.ts";
import { callAndHold } from "./removal-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";
import { FAMILY_2, historyOf, PARENT_F1, seedTodoWorld, SUPER_ADMIN } from "./todo-support.ts";

/**
 * The to-do load's family owner after U15 (BR180.10, NFR3.3, NFR11.1). The fixed list: allowed, refused, out of reach,
 * repeated call, two at once (a second load, and the family's removal in both orders). "Outdated screen" is not
 * applicable: the function is for the service only. The tests of the rest of the load stay in todo-migration.test.ts.
 */
const TASK = { topic: "Kitalált kerti teendő", owner_family_id: FAMILY_2 };
const SOURCE = "u15:todo:a:1";

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`migration to-do load in ${schema}`, () => {
    let db: pg.Client;
    let first: pg.Client;
    let second: pg.Client;

    before(async () => {
      db = await openDirectoryDatabase(schema);
      first = await openDatabase();
      second = await openDatabase();
      await useSchema(first, schema);
      await useSchema(second, schema);
    });
    after(async () => {
      await Promise.all([db.end(), first.end(), second.end()]);
    });
    beforeEach(async () => {
      await first.query("rollback");
      await seedTodoWorld(db, schema);
    });

    const load = (source = SOURCE, todo: unknown = TASK, options = {}) =>
      loadAs(db, schema, "migration_load_todo", source, todo, options);
    const tasks = () => rowCount(db, "todo_tasks");
    const archive = (extra = "") =>
      db.query(
        `update families set status = 'archived', archived_at = now()${extra} where id = $1`,
        [FAMILY_2],
      );
    const notFound = (answer: Awaited<ReturnType<typeof load>>) =>
      assert.deepEqual(
        [answer.state, answer.field, answer.reason],
        ["validation", "owner", "not_found"],
        JSON.stringify(answer),
      );

    it("allowed: an active family of the community owns the loaded task", async () => {
      const answer = await load();
      assert.equal(answer.state, "success", JSON.stringify(answer));
      const row = (
        await db.query("select owner_family_id, status from todo_tasks where id = $1", [
          answer.reference,
        ])
      ).rows[0];
      assert.deepEqual(row, { owner_family_id: FAMILY_2, status: "open" });
    });

    it("refused: a removed family gets no new task and nothing is written", async () => {
      await archive();
      notFound(await load());
      assert.equal(await tasks(), 0);
    });

    it("refused: an anonymised family gets no new task, even for a task already done", async () => {
      await archive(", anonymized_at = now()");
      notFound(await load("u15:todo:b:1", { ...TASK, status: "done" }));
      assert.equal(await tasks(), 0);
    });

    it("refused: only the service role may call it", async () => {
      await assertServiceOnly(
        db,
        schema,
        [SUPER_ADMIN, PARENT_F1],
        "migration_load_todo($1, $2, $3::jsonb)",
        [SOURCE, ORGANIZATION, JSON.stringify(TASK)],
      );
      assert.equal(await tasks(), 0);
    });

    it("out of reach: a family of another community is not found, as is a text that is no identifier", async () => {
      notFound(await load(SOURCE, TASK, { organization: OTHER_ORGANIZATION }));
      notFound(await load(SOURCE, { ...TASK, owner_family_id: "nem-azonosito" }));
      assert.equal(await tasks(), 0);
    });

    it("repeated call: a task loaded before the removal still answers replayed, ahead of the family check", async () => {
      const stored = await load();
      await archive();
      const again = await load();
      assert.deepEqual(
        [again.state, again.code, again.reference],
        ["success", "replayed", stored.reference],
      );
      assert.equal(await tasks(), 1);
    });

    it("two at once: the same task loaded twice at the same moment is stored once (NFR5.2)", async () => {
      const held = await serviceCallAndHold(
        first,
        schema,
        "migration_load_todo($1, $2, $3::jsonb)",
        [SOURCE, ORGANIZATION, JSON.stringify(TASK)],
      );
      const waited = await afterWaiting(db, first, second, () =>
        loadAs(second, schema, "migration_load_todo", SOURCE, TASK),
      );
      assert.equal(held.state, "success", JSON.stringify(held));
      assert.deepEqual([waited.code, waited.reference], ["replayed", held.reference]);
      assert.equal(await tasks(), 1);
    });

    it("two at once: a removal that comes first makes the waiting load refuse", async () => {
      const removal = await removalCall(db, "family", FAMILY_2, "u15-todo-removal-first");
      const removed = await callAndHold(
        first,
        schema,
        removal.account,
        removal.sql,
        removal.values,
      );
      assert.equal(removed.state, "success", JSON.stringify(removed));
      notFound(
        await afterWaiting(db, first, second, () =>
          loadAs(second, schema, "migration_load_todo", SOURCE, TASK),
        ),
      );
      assert.equal(await tasks(), 0);
    });

    it("two at once: a removal that comes second waits, then handles the new task (NFR11.1)", async () => {
      const held = await serviceCallAndHold(
        first,
        schema,
        "migration_load_todo($1, $2, $3::jsonb)",
        [SOURCE, ORGANIZATION, JSON.stringify(TASK)],
      );
      assert.equal(held.state, "success", JSON.stringify(held));
      const removal = await removalCall(db, "family", FAMILY_2, "u15-todo-load-first");
      const removed = await afterWaiting(db, first, second, () =>
        callFunction(second, schema, removal.account, removal.sql, removal.values),
      );
      assert.equal(removed.state, "success", JSON.stringify(removed));
      const row = (
        await db.query("select needs_attention from todo_tasks where id = $1", [held.reference])
      ).rows[0];
      assert.equal(row.needs_attention, true, "the removal saw the new task and flagged it");
      assert.deepEqual(
        (await historyOf(db, held.reference!)).map((entry) => entry.change),
        ["migrated"],
      );
    });
  });
}
