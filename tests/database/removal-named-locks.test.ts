import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  PARENT_F1,
  PARENT_ROW_F1,
  PARENT_ROW_F2,
  PARENT_ROW_OTHER,
  SUPER_ADMIN,
  uuid,
} from "./directory-support.ts";
import { insertBook } from "./library-support.ts";
import {
  afterwards,
  type Command,
  crossing,
  holdRows,
  start,
  valueOf,
} from "./removal-lock-support.ts";
import {
  CHECKLIST_EVENT,
  DUTY_FREE,
  familyVersion,
  type Result,
  seedRemovalWorld,
  TODO_CLAIMED,
} from "./removal-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";
import { insertTodo } from "./todo-support.ts";

const RACE_BOOK = uuid(9921);
const NEW_BOOK_TITLE = "Új könyv a levelezőlistáról";
const ROLE_NAME = "Szervező";

type Order = "removal first" | "command first" | "afterwards";

type Case = {
  name: string;
  command: Command;
  /** What the command answers when the removal came first (null: only the final state is checked). */
  refusal: { state: string } | null;
  /** The rows the command wrote, and what the removal made of them, checked once both have finished. */
  final: (order: Order) => Promise<void>;
};

/**
 * Commands that name another family or parent, against the removal of that family (U1; FR1.1 to FR1.5, FR1.7,
 * BR1.1 to BR1.5, BR2). The overlap is forced, never left to chance: one command keeps its transaction open, the other
 * starts, waits for the standing lock, and only then the first commits. A deadlock or a lock timeout rejects the call
 * and fails the test. The removal is always of the first family; the named parent or family is always its own.
 *
 * Expected results, stated before the run:
 *  - removal first (and "afterwards"): the command waits, then refuses with its usual answer and writes nothing;
 *  - command first: the removal waits, then ends what the command wrote, so nothing is left that names the removed
 *    family or its parents.
 */
for (const schema of DIRECTORY_SCHEMAS) {
  describe(`removal against commands that name the family, in ${schema}`, () => {
    let db: pg.Client;
    let first: pg.Client;
    let second: pg.Client;
    let holder: pg.Client;

    before(async () => {
      db = await openDirectoryDatabase(schema);
      first = await openDatabase();
      second = await openDatabase();
      holder = await openDatabase();
      await useSchema(first, schema);
      await useSchema(second, schema);
      await useSchema(holder, schema);
    });
    after(async () => {
      await first.query("rollback").catch(() => undefined);
      await holder.query("rollback").catch(() => undefined);
      await Promise.all([db.end(), first.end(), second.end(), holder.end()]);
    });
    beforeEach(async () => {
      await first.query("rollback").catch(() => undefined);
      await holder.query("rollback").catch(() => undefined);
      await seedRemovalWorld(db, schema);
      await db.query("delete from event_roles where name = $1", [ROLE_NAME]);
      await db.query("delete from books where title = $1", [NEW_BOOK_TITLE]);
      await insertBook(db, { id: RACE_BOOK, owner: PARENT_ROW_F2, title: "Szabad könyv" });
    });

    const context = () => ({ schema, observer: db, first, second });
    const one = async (sql: string, values: unknown[] = []) =>
      (await db.query(sql, values)).rows[0] as Record<string, unknown>;
    const version = async (table: string, id: string) =>
      Number((await one(`select version from ${table} where id = $1`, [id])).version);

    const versionsOf = async (ids: string[]) => {
      const out: number[] = [];
      for (const id of ids) out.push(await version("todo_tasks", id));
      return out;
    };

    const removal: Command = {
      account: SUPER_ADMIN,
      sql: "family_archive($1, $2, $3)",
      values: async () => [nextKey("rm"), FAMILY_1, await familyVersion(db, FAMILY_1)],
    };

    const libraryAdd: Case = {
      name: "a book added for the family's parent",
      command: {
        account: SUPER_ADMIN,
        sql: "library_book_add($1, $2, 'Szerző', null, $3)",
        values: async () => [nextKey("ba"), NEW_BOOK_TITLE, PARENT_ROW_F1],
      },
      refusal: { state: "validation" },
      final: async (order) => {
        const rows = (
          await db.query("select owner_parent_id from books where title = $1", [NEW_BOOK_TITLE])
        ).rows;
        if (order === "command first") {
          assert.equal(rows.length, 1, "the book was written");
          assert.equal(rows[0].owner_parent_id, null, "the removal cleared the owner");
        } else {
          assert.equal(rows.length, 0, "no book of a removed person");
        }
      },
    };

    const libraryChange: Case = {
      name: "a book given to the family's parent",
      command: {
        account: SUPER_ADMIN,
        sql: "library_book_change($1, $2, $3, 'Szabad könyv', 'Teszt Szerző', null, $4)",
        values: async () => [
          nextKey("bc"),
          RACE_BOOK,
          await version("books", RACE_BOOK),
          PARENT_ROW_F1,
        ],
      },
      refusal: { state: "validation" },
      final: async (order) => {
        const owner = (await one("select owner_parent_id from books where id = $1", [RACE_BOOK]))
          .owner_parent_id;
        assert.equal(owner, order === "command first" ? null : PARENT_ROW_F2);
      },
    };

    const roleSave: Case = {
      name: "an event role given to the family's parent",
      command: {
        account: SUPER_ADMIN,
        sql: "event_role_save($1, $2, null, null, $3, $4, null, false)",
        values: async () => [nextKey("er"), CHECKLIST_EVENT, ROLE_NAME, PARENT_ROW_F1],
      },
      refusal: { state: "validation" },
      final: async (order) => {
        const rows = (
          await db.query("select parent_id from event_roles where name = $1", [ROLE_NAME])
        ).rows;
        if (order === "command first") {
          assert.equal(rows.length, 1, "the role was written");
          assert.equal(rows[0].parent_id, null, "the removal cleared the person");
        } else {
          assert.equal(rows.length, 0, "no role for a removed person");
        }
      },
    };

    const todoPull: Case = {
      name: "a to-do claimed by the family's parent pulled to an event",
      command: {
        account: SUPER_ADMIN,
        sql: "todo_pull_to_event($1, $2, $3::uuid[], $4::integer[])",
        values: async () => [
          nextKey("tp"),
          CHECKLIST_EVENT,
          [TODO_CLAIMED],
          [await version("todo_tasks", TODO_CLAIMED)],
        ],
      },
      refusal: null,
      final: async () => {
        const claims = Number(
          (
            await one("select count(*)::int as n from checklist_claims where parent_id = $1", [
              PARENT_ROW_F1,
            ])
          ).n,
        );
        assert.equal(claims, 0, "no claim of a removed parent is left on a checklist task");
      },
    };

    const grantAdd: Case = {
      name: "a role given to the family's parent account",
      command: {
        account: SUPER_ADMIN,
        sql: "grant_change($1, 'add', $2, 'kindergarten_teacher', 'organization', $3)",
        values: async () => [nextKey("gr"), PARENT_F1, ORGANIZATION],
      },
      refusal: { state: "validation" },
      final: async (order) => {
        const grants = Number(
          (
            await one(
              `select count(*)::int as n from app_role_grants
              where subject_id = $1 and role = 'kindergarten_teacher' and revoked_at is null`,
              [PARENT_F1],
            )
          ).n,
        );
        if (order !== "command first") assert.equal(grants, 0, "no role for a removed person");
        const status = (await one("select status from accounts where id = $1", [PARENT_F1])).status;
        assert.equal(status, "deactivated", "the removal ended the account");
      },
    };

    const dutyReassign: Case = {
      name: "a duty given to the family",
      command: {
        account: SUPER_ADMIN,
        sql: "duty_reassign($1, $2, $3, $4)",
        values: async () => [nextKey("dr"), DUTY_FREE, await version("tasks", DUTY_FREE), FAMILY_1],
      },
      refusal: { state: "conflict" },
      final: async () => {
        const places = Number(
          (
            await one(
              "select count(*)::int as n from assignments where task_id = $1 and family_id = $2 and status <> 'removed'",
              [DUTY_FREE, FAMILY_1],
            )
          ).n,
        );
        assert.equal(places, 0, "no live place of a removed family");
      },
    };

    const cases = [libraryAdd, libraryChange, roleSave, todoPull, grantAdd, dutyReassign];

    for (const item of cases) {
      it(`allowed: ${item.name} succeeds when no removal is running`, async () => {
        const result = await callFunction(
          second,
          schema,
          item.command.account,
          item.command.sql,
          await item.command.values(),
        );
        assert.equal(result.state, "success", JSON.stringify(result));
      });

      it(`two at once, removal first: ${item.name} waits for the removal, then is refused and writes nothing`, async () => {
        const result = await crossing(context(), removal, item.command);
        assert.equal(result.first.state, "success", JSON.stringify(result.first));
        assert.equal(result.waited, true, "the command waited for the family's standing lock");
        if (item.refusal)
          assert.equal(result.second.state, item.refusal.state, JSON.stringify(result.second));
        await item.final("removal first");
      });

      it(`two at once, command first: ${item.name} finishes, then the removal ends what it wrote`, async () => {
        const result = await crossing(context(), item.command, removal);
        assert.equal(result.first.state, "success", JSON.stringify(result.first));
        assert.equal(result.waited, true, "the removal waited for the shared standing lock");
        assert.equal(result.second.state, "success", JSON.stringify(result.second));
        await item.final("command first");
      });

      it(`afterwards: ${item.name} after a finished removal gets the usual refusal`, async () => {
        const result = await afterwards(context(), removal, item.command);
        assert.equal(result.first.state, "success", JSON.stringify(result.first));
        if (item.refusal)
          assert.equal(result.second.state, item.refusal.state, JSON.stringify(result.second));
        await item.final("afterwards");
      });
    }

    it("outdated screen: a duty given with an old version is refused with the usual conflict", async () => {
      const result = await callFunction(
        second,
        schema,
        SUPER_ADMIN,
        "duty_reassign($1, $2, $3, $4)",
        [nextKey("old"), DUTY_FREE, 99, FAMILY_1],
      );
      assert.deepEqual([result.state, result.code], ["conflict", "VERSION_CONFLICT"]);
    });

    it("repeated click: the same key twice adds one book and answers the second time as a replay", async () => {
      const keyValue = nextKey("rep");
      const send = () =>
        callFunction(second, schema, SUPER_ADMIN, "library_book_add($1, $2, 'Szerző', null, $3)", [
          keyValue,
          NEW_BOOK_TITLE,
          PARENT_ROW_F1,
        ]);
      assert.equal((await send()).state, "success");
      const again = await send();
      assert.equal(again.code, "replayed", JSON.stringify(again));
      const rows = await db.query("select 1 from books where title = $1", [NEW_BOOK_TITLE]);
      assert.equal(rows.rowCount, 1);
    });

    it("out of reach: naming a parent of another community takes no lock and does not wait for a removal", async () => {
      const held = await holdRows(
        holder,
        "select pg_advisory_xact_lock(platform_family_standing_key($1))",
        [FAMILY_1],
      );
      try {
        const started = await start(
          db,
          second,
          () =>
            callFunction(
              second,
              schema,
              SUPER_ADMIN,
              "library_book_add($1, $2, 'Szerző', null, $3)",
              [nextKey("oor"), NEW_BOOK_TITLE, PARENT_ROW_OTHER],
            ),
          false,
        );
        assert.equal(started.waited, false, "the call did not wait for the first family's lock");
        const answer = valueOf(await started.outcome) as Result;
        assert.equal(answer.state, "validation", JSON.stringify(answer));
      } finally {
        await held.release();
      }
    });

    it("too many named: a pull whose claimants span 51 families takes no lock and gets the existing too-many answer", async () => {
      const todos: string[] = [TODO_CLAIMED];
      await insertManyClaimants(50, todos);
      const lock = await holdRows(
        holder,
        "select pg_advisory_xact_lock(platform_family_standing_key($1))",
        [FAMILY_1],
      );
      try {
        const started = await start(
          db,
          second,
          async () =>
            callFunction(
              second,
              schema,
              SUPER_ADMIN,
              "todo_pull_to_event($1, $2, $3::uuid[], $4::integer[])",
              [nextKey("many"), CHECKLIST_EVENT, todos, await versionsOf(todos)],
            ),
          false,
        );
        assert.equal(started.waited, false, "no lock was taken, so nothing waited");
        const answer = valueOf(await started.outcome) as Result;
        assert.deepEqual([answer.state, answer.code], ["validation", "too_many_tasks"]);
      } finally {
        await lock.release();
      }
      const links = await db.query("select 1 from todo_event_links");
      assert.equal(links.rowCount, 0, "nothing was pulled");
    });

    it("fifty families are still named: the same pull with one family fewer waits for the removal", async () => {
      const todos: string[] = [TODO_CLAIMED];
      await insertManyClaimants(49, todos);
      const lock = await holdRows(
        holder,
        "select pg_advisory_xact_lock(platform_family_standing_key($1))",
        [FAMILY_1],
      );
      const versions = await versionsOf(todos);
      const started = await start(db, second, () =>
        callFunction(
          second,
          schema,
          SUPER_ADMIN,
          "todo_pull_to_event($1, $2, $3::uuid[], $4::integer[])",
          [nextKey("fifty"), CHECKLIST_EVENT, todos, versions],
        ),
      );
      assert.equal(started.waited, true);
      await lock.release();
      const answer = valueOf(await started.outcome) as Result;
      assert.equal(answer.state, "success", JSON.stringify(answer));
    });

    /** Creates families with one parent each, and one to-do per parent claimed by that parent. */
    async function insertManyClaimants(count: number, todos: string[]) {
      for (let n = 0; n < count; n += 1) {
        const family = uuid(70000 + n * 3);
        const parent = uuid(70001 + n * 3);
        const todo = uuid(70002 + n * 3);
        await db.query(
          "insert into families (id, organization_id, display_name) values ($1, $2, $3)",
          [family, ORGANIZATION, `Tömeg család ${n}`],
        );
        await db.query(
          "insert into parents (id, organization_id, family_id, display_name, account_id) values ($1, $2, $3, $4, null)",
          [parent, ORGANIZATION, family, `Tömeg szülő ${n}`],
        );
        await insertTodo(db, { id: todo, topic: `Tömeges teendő ${n}`, claimant: parent });
        todos.push(todo);
      }
    }

    it("the three-input entry still resolves without ambiguity, and the four-input form refuses more than 50 families", async () => {
      const three = await db.query("select platform_idempotency_check('op', 'k', 'fp') as r");
      assert.equal(three.rows[0].r.status, "new");
      const four = await db.query(
        "select platform_idempotency_check('op', 'k', 'fp', '{}'::uuid[]) as r",
      );
      assert.equal(four.rows[0].r.status, "new");
      const many = await db.query(
        "select platform_idempotency_check('op', 'k', 'fp', array(select gen_random_uuid() from generate_series(1, 51))) as r",
      );
      assert.equal(many.rows[0].r.status, "too_many_named");
    });

    it("a parent never changes family: no function of the schema sets parents.family_id", async () => {
      const pattern = String.raw`update\s+parents\s+set\s+((?!\mwhere\M)[^;])*\mfamily_id\s*=`;
      const sanity = await db.query(
        "select 'update parents set x = 1, family_id = 2' ~* $1 as hit",
        [pattern],
      );
      assert.equal(sanity.rows[0].hit, true, "the pattern catches what it is meant to catch");
      const rows = await db.query(
        `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = $1 and p.prosrc ~* $2`,
        [schema, pattern],
      );
      assert.deepEqual(
        rows.rows.map((row) => row.proname),
        [],
        "a function that moves a parent to another family breaks the named locks (BR1.5)",
      );
    });
  });
}
