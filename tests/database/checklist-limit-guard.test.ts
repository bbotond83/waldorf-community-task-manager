import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  CO_PARENT_F1,
  DIRECTORY_SCHEMAS,
  EVENT_OTHER,
  FAMILY_2,
  openDirectoryDatabase,
} from "./directory-support.ts";
import {
  caller,
  checklistOf,
  COMMUNITY_EVENT,
  GROUP_EVENT,
  idsOf,
  json,
  nextKey,
  rowsOf,
  seedEventWorld,
  seedSampleChecklist,
  uuid,
} from "./checklist-support.ts";
import { type DbError, start, valueOf } from "./removal-lock-support.ts";
import { bindSchema, openDatabase, OTHER_ORGANIZATION } from "./stack-support.ts";
import {
  ADMIN_G1,
  FAMILY_1,
  PARENT_F1,
  PARENT_F2,
  PARENT_ROW_CO,
  PARENT_ROW_F1,
  PARENT_ROW_F2,
} from "./working-groups-support.ts";

/**
 * U4 FR10.1 and FR10.2 (BR3.1 to BR3.4, NFR2.1, NFR6.5, NFR6.6): the database itself holds a checklist task's helper
 * limit. Direct writes as the schema owner stand for "any other write path"; the claim functions are checked to answer
 * first and unchanged. Two-at-once cases are forced: one transaction stays open after its count (it holds the task row)
 * while the other is started and seen waiting on that lock, and each order is run on purpose. All data is invented.
 *
 * The sample checklist of the first group's event has "Székek bevitele" (2 helpers), "Süti sütése" (1 helper, time
 * matters) and "Nyári virágok" (1 helper) in the parents' section.
 */
type Refusal = { state: string; reference: null; code: string } & Record<string, unknown>;
const OTHER_CHECKLIST = uuid(9701);
const OTHER_SECTION = uuid(9702);
const OTHER_TASK = uuid(9703);

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`checklist helper limit guard in ${schema}`, () => {
    let db: pg.Client;
    let first: pg.Client;
    let second: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
      first = await openDatabase();
      second = await openDatabase();
      await bindSchema(first, schema);
      await bindSchema(second, schema);
    });
    after(async () => {
      await second.end();
      await first.end();
      await db.end();
    });

    const call = caller(() => db, schema);
    let task: (title: string) => string = () => "";

    beforeEach(async () => {
      await seedEventWorld(db, schema);
      await db.query("delete from checklist_templates");
      await seedSampleChecklist(call, ADMIN_G1, GROUP_EVENT, true, db);
      const ids = await idsOf(db, GROUP_EVENT);
      task = ids.task;
    });

    /** A claim written straight into the table on a connection (the owner role: "any other write path"). */
    const insertClaim = (
      client: pg.Client,
      taskId: string,
      parent: string | null,
      family: string | null,
      typedName: string | null = null,
    ) =>
      client.query(
        `insert into checklist_claims (organization_id, event_id, task_id, parent_id, family_id, typed_name)
         select t.organization_id, t.event_id, t.id, $2, $3, $4 from event_checklist_tasks t where t.id = $1 returning id`,
        [taskId, parent, family, typedName],
      );
    const setLimit = (client: pg.Client, taskId: string, helpers: number) =>
      client.query("update event_checklist_tasks set helpers_needed = $2 where id = $1", [
        taskId,
        helpers,
      ]);
    /** The refusal a guard raised (through platform_abort, SQLSTATE U3R00); any other outcome fails the test. */
    const refusalOf = async (work: Promise<unknown>): Promise<Refusal> => {
      let error: DbError | undefined;
      try {
        await work;
      } catch (caught) {
        error = caught as DbError;
      }
      assert.ok(error, "the write was expected to be refused");
      assert.equal(error.code, "U3R00", error.message);
      return JSON.parse(error.detail!) as Refusal;
    };
    const claimsOn = async (taskId: string) =>
      (await rowsOf(db, "checklist_claims", "task_id = $1", [taskId])).length;
    const limitOf = async (taskId: string) =>
      (await db.query("select helpers_needed from event_checklist_tasks where id = $1", [taskId]))
        .rows[0].helpers_needed as number;
    const claim = (account: string, taskId: string, key = nextKey("cl")) =>
      call(account, "checklist_claim($1, $2, $3, $4)", [key, taskId, null, null]);
    const claimTyped = (account: string, taskId: string, name = "Vendég Vince") =>
      call(account, "checklist_claim_typed($1, $2, $3, $4, $5)", [
        nextKey("ty"),
        taskId,
        name,
        null,
        null,
      ]);
    const taskVersion = async (taskId: string) =>
      (await db.query("select version from event_checklist_tasks where id = $1", [taskId])).rows[0]
        .version as number;
    /** The task save body an open screen would send for a new limit (title and section unchanged). */
    const limitBody = async (taskId: string, helpers: number) =>
      json({
        id: taskId,
        expected_version: await taskVersion(taskId),
        section_id: (
          await db.query("select section_id from event_checklist_tasks where id = $1", [taskId])
        ).rows[0].section_id,
        title: "Székek bevitele",
        helpers_needed: helpers,
      });
    const saveBody = (body: string, key: string) =>
      call(ADMIN_G1, "checklist_task_save($1, $2, $3, $4::jsonb)", [key, GROUP_EVENT, null, body]);
    const saveLimit = async (taskId: string, helpers: number, key = nextKey("sv")) =>
      saveBody(await limitBody(taskId, helpers), key);
    const TASK_TAKEN = { state: "conflict", reference: null, code: "TASK_TAKEN" };
    const REQUEST_INVALID = { state: "validation", reference: null, code: "request_invalid" };
    const belowClaims = (claims: number) => ({
      state: "validation",
      reference: null,
      code: "field_invalid",
      field: "helpers_needed",
      reason: "below_claims",
      claims,
    });

    describe("the claim guard (BR3.1, BR3.3)", () => {
      it("allowed: direct inserts up to the limit succeed, a typed name counting like a parent", async () => {
        await insertClaim(db, task("Székek bevitele"), PARENT_ROW_F1, FAMILY_1);
        await insertClaim(db, task("Székek bevitele"), null, null, "Vendég Vince");
        assert.equal(await claimsOn(task("Székek bevitele")), 2);
      });

      it("refused: a direct insert at the limit is TASK_TAKEN, and an insert naming no one is request_invalid; nothing is written", async () => {
        await insertClaim(db, task("Süti sütése"), PARENT_ROW_F1, FAMILY_1);
        assert.deepEqual(
          await refusalOf(insertClaim(db, task("Süti sütése"), PARENT_ROW_F2, FAMILY_2)),
          TASK_TAKEN,
        );
        assert.deepEqual(
          await refusalOf(insertClaim(db, task("Süti sütése"), null, null, "Vendég Vince")),
          TASK_TAKEN,
        );
        assert.equal(await claimsOn(task("Süti sütése")), 1);
        assert.deepEqual(
          await refusalOf(insertClaim(db, task("Nyári virágok"), null, null, null)),
          REQUEST_INVALID,
        );
        assert.equal(await claimsOn(task("Nyári virágok")), 0);
      });

      it("refused: a claim is never moved to another task; an update that keeps its task passes", async () => {
        const moved = (await insertClaim(db, task("Süti sütése"), PARENT_ROW_F1, FAMILY_1)).rows[0]
          .id as string;
        assert.deepEqual(
          await refusalOf(
            db.query("update checklist_claims set task_id = $2 where id = $1", [
              moved,
              task("Nyári virágok"),
            ]),
          ),
          REQUEST_INVALID,
        );
        await db.query(
          "update checklist_claims set task_id = task_id, note = 'Marad' where id = $1",
          [moved],
        );
        assert.deepEqual(
          (await rowsOf(db, "checklist_claims", "id = $1", [moved])).map((row) => [
            row.task_id,
            row.note,
          ]),
          [[task("Süti sütése"), "Marad"]],
        );
      });

      it("the functions answer first and unchanged: TASK_TAKEN, ALREADY_CLAIMED and the typed claim (BR3.4)", async () => {
        assert.equal((await claim(PARENT_F1, task("Süti sütése"))).state, "success");
        assert.deepEqual(await claim(PARENT_F2, task("Süti sütése")), TASK_TAKEN);
        assert.deepEqual(await claimTyped(ADMIN_G1, task("Süti sütése")), TASK_TAKEN);
        assert.equal((await claim(PARENT_F1, task("Székek bevitele"))).state, "success");
        assert.deepEqual(await claim(PARENT_F1, task("Székek bevitele")), {
          state: "conflict",
          reference: null,
          code: "ALREADY_CLAIMED",
        });
        assert.equal((await claimTyped(ADMIN_G1, task("Székek bevitele"))).state, "success");
        assert.deepEqual(await claim(PARENT_F2, task("Székek bevitele")), TASK_TAKEN);
        assert.equal(await claimsOn(task("Székek bevitele")), 2);
      });

      it("out of reach: a task of another community is refused by the claim function as today", async () => {
        await db.query(
          "insert into event_checklists (id, organization_id, event_id) values ($1, $2, $3)",
          [OTHER_CHECKLIST, OTHER_ORGANIZATION, EVENT_OTHER],
        );
        await db.query(
          `insert into event_checklist_sections (id, organization_id, checklist_id, event_id, position, title, kind)
           values ($1, $2, $3, $4, 1, 'Szülők', 'parents')`,
          [OTHER_SECTION, OTHER_ORGANIZATION, OTHER_CHECKLIST, EVENT_OTHER],
        );
        await db.query(
          `insert into event_checklist_tasks (id, organization_id, event_id, section_id, position, title)
           values ($1, $2, $3, $4, 1, 'Idegen feladat')`,
          [OTHER_TASK, OTHER_ORGANIZATION, EVENT_OTHER, OTHER_SECTION],
        );
        assert.deepEqual(await claim(PARENT_F1, OTHER_TASK), {
          state: "denied",
          reference: null,
          code: "CHECKLIST_TASK_UNAVAILABLE",
        });
        assert.equal(await claimsOn(OTHER_TASK), 0);
      });

      it("outdated screen: the limit lowered after the screen loaded, the claim is refused", async () => {
        assert.equal((await claim(PARENT_F1, task("Székek bevitele"))).state, "success");
        const screen = await checklistOf(call, PARENT_F2, GROUP_EVENT);
        const shown = screen.item.sections
          .flatMap((section) => section.tasks)
          .find((row) => row.id === task("Székek bevitele"))!;
        assert.equal(shown.can.claim, true, "the screen offered the place");
        await setLimit(db, task("Székek bevitele"), 1);
        assert.deepEqual(await claim(PARENT_F2, task("Székek bevitele")), TASK_TAKEN);
        assert.deepEqual(
          await refusalOf(insertClaim(db, task("Székek bevitele"), PARENT_ROW_F2, FAMILY_2)),
          TASK_TAKEN,
        );
        assert.equal(await claimsOn(task("Székek bevitele")), 1);
      });

      it("repeated click: the same claim key gives the replay and one claim", async () => {
        const key = nextKey("same");
        const once = await claim(PARENT_F1, task("Süti sütése"), key);
        const again = await claim(PARENT_F1, task("Süti sütése"), key);
        assert.equal(once.state, "success");
        assert.deepEqual(
          [again.state, again.code, again.reference],
          ["success", "replayed", once.reference],
        );
        assert.equal(await claimsOn(task("Süti sütése")), 1);
      });

      it("the to-do pull with a claimant still adds the task with its claim, for a parent and for a typed name", async () => {
        const add = async (title: string, ref: string, claimant: unknown) =>
          (
            await db.query(
              `select ${schema}.checklist_add_task($1, $2::jsonb, $3, $4::jsonb) as id`,
              [COMMUNITY_EVENT, json({ section_title: "Teendők", title }), ref, json(claimant)],
            )
          ).rows[0].id as string;
        const byParent = await add("Kerítés festése", "todo:u4-1", { parent_id: PARENT_ROW_F1 });
        const byName = await add("Pad javítása", "todo:u4-2", { typed_name: "Vendég Vince" });
        assert.equal(await claimsOn(byParent), 1);
        assert.equal(await claimsOn(byName), 1);
      });
    });

    describe("the limit guard (BR3.2)", () => {
      it("allowed: raising, keeping and lowering to exactly the claim count pass", async () => {
        const chairs = task("Székek bevitele");
        await insertClaim(db, chairs, PARENT_ROW_F1, FAMILY_1);
        await setLimit(db, chairs, 5);
        await setLimit(db, chairs, 5);
        await setLimit(db, chairs, 1);
        assert.equal(await limitOf(chairs), 1);
      });

      it("refused: a direct lower below the claim count answers field_invalid on helpers_needed with the count, and changes nothing", async () => {
        const chairs = task("Székek bevitele");
        await insertClaim(db, chairs, PARENT_ROW_F1, FAMILY_1);
        await insertClaim(db, chairs, PARENT_ROW_F2, FAMILY_2);
        assert.deepEqual(await refusalOf(setLimit(db, chairs, 1)), belowClaims(2));
        assert.equal(await limitOf(chairs), 2);
      });

      it("outdated screen: a claim added after the screen loaded, the task save is refused by the function's own answer (BR3.4)", async () => {
        const chairs = task("Székek bevitele");
        await insertClaim(db, chairs, PARENT_ROW_F1, FAMILY_1);
        await insertClaim(db, chairs, PARENT_ROW_CO, FAMILY_1);
        const saved = await saveLimit(chairs, 1);
        assert.deepEqual(
          [saved.state, saved.code, saved.field, saved.reason, saved.claims],
          ["validation", "field_invalid", "helpers_needed", "below_claims", 2],
        );
        assert.equal(await limitOf(chairs), 2);
      });

      it("repeated click: the same save key gives the replay and changes the limit once", async () => {
        const chairs = task("Székek bevitele");
        const key = nextKey("same-save");
        const body = await limitBody(chairs, 3);
        const once = await saveBody(body, key);
        assert.equal(once.state, "success", String(once.code));
        const again = await saveBody(body, key);
        assert.deepEqual([again.state, again.code], ["success", "replayed"]);
        assert.equal(await limitOf(chairs), 3);
      });
    });

    describe("removal anonymisation (W5, NFR6.5)", () => {
      const removeParent = async (parent: string) =>
        (await db.query(`select ${schema}.checklists_removal_apply('parent', $1) as r`, [parent]))
          .rows[0].r as { to_clear: number };

      it("anonymises a claimant on a full task and keeps the place taken", async () => {
        const cake = task("Süti sütése");
        await insertClaim(db, cake, PARENT_ROW_F1, FAMILY_1);
        await db.query("update event_checklist_tasks set done_at = now() where id = $1", [cake]);
        assert.equal((await removeParent(PARENT_ROW_F1)).to_clear, 1);
        assert.deepEqual(
          (await rowsOf(db, "checklist_claims", "task_id = $1", [cake])).map((row) => [
            row.parent_id,
            row.family_id,
          ]),
          [[null, null]],
        );
        const view = await checklistOf(call, ADMIN_G1, GROUP_EVENT);
        const shown = view.item.sections.flatMap((s) => s.tasks).find((row) => row.id === cake)!;
        assert.deepEqual([shown.helpers_taken, shown.helpers_needed], [1, 1]);
      });

      it("anonymises a claimant on a task over its limit (made by the test) and keeps both places taken; a new claim there is still refused", async () => {
        const chairs = task("Székek bevitele");
        await insertClaim(db, chairs, PARENT_ROW_F1, FAMILY_1);
        await insertClaim(db, chairs, PARENT_ROW_F2, FAMILY_2);
        // The over-limit task cannot arise through any write path, so the test makes one with the limit guard off for
        // one statement, as the schema owner.
        await db.query("begin");
        await db.query(
          "alter table event_checklist_tasks disable trigger event_checklist_tasks_limit",
        );
        await setLimit(db, chairs, 1);
        await db.query(
          "alter table event_checklist_tasks enable trigger event_checklist_tasks_limit",
        );
        await db.query("commit");
        await db.query("update event_checklist_tasks set done_at = now() where id = $1", [chairs]);
        assert.equal((await removeParent(PARENT_ROW_F1)).to_clear, 1);
        const claims = await rowsOf(db, "checklist_claims", "task_id = $1", [chairs]);
        assert.equal(claims.length, 2, "the anonymised place stays taken");
        assert.equal(claims.filter((row) => row.parent_id === null).length, 1);
        assert.deepEqual(
          await refusalOf(insertClaim(db, chairs, PARENT_ROW_CO, FAMILY_1)),
          TASK_TAKEN,
        );
      });
    });

    describe("two at once, forced (NFR2.1)", () => {
      /** One open transaction holds the task row after its count; the other must wait on that lock. */
      const heldThen = async (
        held: (client: pg.Client) => Promise<unknown>,
        other: (client: pg.Client) => Promise<unknown>,
      ) => {
        await first.query("begin");
        try {
          await held(first);
          const pending = await start(db, second, () => other(second), true);
          assert.equal(pending.waited, true, "the second write waited on the task lock");
          await first.query("commit");
          return await pending.outcome;
        } catch (error) {
          await first.query("rollback").catch(() => undefined);
          throw error;
        }
      };
      const refusalOfSettled = (settled: PromiseSettledResult<unknown>): Refusal => {
        assert.equal(settled.status, "rejected", "the second write was expected to be refused");
        const error = (settled as PromiseRejectedResult).reason as DbError;
        assert.equal(error.code, "U3R00", error.message);
        return JSON.parse(error.detail!) as Refusal;
      };

      for (const order of ["first family first", "second family first"] as const) {
        it(`two direct inserts for the last place (${order}): exactly one succeeds, the other is TASK_TAKEN`, async () => {
          const cake = task("Süti sütése");
          const [a, b] =
            order === "first family first"
              ? [
                  [PARENT_ROW_F1, FAMILY_1],
                  [PARENT_ROW_F2, FAMILY_2],
                ]
              : [
                  [PARENT_ROW_F2, FAMILY_2],
                  [PARENT_ROW_F1, FAMILY_1],
                ];
          const settled = await heldThen(
            (client) => insertClaim(client, cake, a![0]!, a![1]!),
            (client) => insertClaim(client, cake, b![0]!, b![1]!),
          );
          assert.deepEqual(refusalOfSettled(settled), TASK_TAKEN);
          const rows = await rowsOf(db, "checklist_claims", "task_id = $1", [cake]);
          assert.deepEqual(
            rows.map((row) => row.parent_id),
            [a![0]],
          );
        });
      }

      it("a limit lowered first, then a claim for the last place: the claim waits and is TASK_TAKEN", async () => {
        const chairs = task("Székek bevitele");
        await insertClaim(db, chairs, PARENT_ROW_F1, FAMILY_1);
        const settled = await heldThen(
          (client) => setLimit(client, chairs, 1),
          (client) => insertClaim(client, chairs, PARENT_ROW_F2, FAMILY_2),
        );
        assert.deepEqual(refusalOfSettled(settled), TASK_TAKEN);
        assert.deepEqual([await claimsOn(chairs), await limitOf(chairs)], [1, 1]);
      });

      it("a claim for the last place first, then a limit lowered: the lower waits and is refused below_claims", async () => {
        const chairs = task("Székek bevitele");
        await insertClaim(db, chairs, PARENT_ROW_F1, FAMILY_1);
        const settled = await heldThen(
          (client) => insertClaim(client, chairs, PARENT_ROW_F2, FAMILY_2),
          (client) => setLimit(client, chairs, 1),
        );
        assert.deepEqual(refusalOfSettled(settled), belowClaims(2));
        assert.deepEqual([await claimsOn(chairs), await limitOf(chairs)], [2, 2]);
      });

      it("through the functions: two parents claim the last place while the first claim is held; the second answers TASK_TAKEN", async () => {
        const cake = task("Süti sütése");
        await first.query("begin");
        let held: Awaited<ReturnType<typeof insertClaim>> | undefined;
        try {
          held = await insertClaim(first, cake, PARENT_ROW_F1, FAMILY_1);
          const pending = await start(db, second, () =>
            caller(() => second, schema)(CO_PARENT_F1, "checklist_claim($1, $2, $3, $4)", [
              nextKey("cl"),
              cake,
              null,
              null,
            ]),
          );
          assert.equal(pending.waited, true);
          await first.query("commit");
          assert.deepEqual(valueOf(await pending.outcome), TASK_TAKEN);
        } catch (error) {
          await first.query("rollback").catch(() => undefined);
          throw error;
        }
        assert.equal(held!.rowCount, 1);
        assert.equal(await claimsOn(cake), 1);
      });
    });
  });
}
