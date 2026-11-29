import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { defaultSeedDeps, seedSchema } from "../../scripts/db/seed.ts";
import {
  BIG_CLEANING_SECTIONS,
  BIG_CLEANING_TASKS,
  buildBigCleaning,
  insertSummerEvent,
  payloadOf,
  readTemplate,
  timingCall,
  type BigCleaningWorld,
  type TemplateItem,
  type TemplatePayload,
  type TimingParent,
} from "./checklist-timing-support.ts";
import { nextKey } from "./directory-support.ts";
import { lockSchemas, openDatabase, prepareSchema, report, useSchema } from "./stack-support.ts";

/**
 * The speed limits of the checklist commands (U11, NFR9.7 and NFR9.8) on the large seed with a full big-cleaning list,
 * in a worker copy only. For each command there is one warm-up and then five measured committed calls as a signed-in
 * account that may do it, each from the same starting state; every measured call must stay under the limit and the
 * median and worst are reported. Set-up and checks are not timed. Every call, the warm-up included, asserts what it
 * changed, so a refused or empty call cannot pass. The world is described in `checklist-timing-support.ts`.
 */

/** NFR9.7: copying the big-cleaning template into an event, and saving it whole. */
const TEMPLATE_LIMIT_MS = 2000;
/** NFR9.8: taking, giving up and marking a task done. */
const ROW_LIMIT_MS = 1000;
const RUNS = 5;
const SCHEMA = "worker_1";
const NOTE = "Kitalált megjegyzés a vállaláshoz";

type Result = Awaited<ReturnType<typeof timingCall>>;

describe(`checklist command timings on the large seed in ${SCHEMA}`, () => {
  let db: pg.Client;
  let world: BigCleaningWorld;

  before(async () => {
    db = await openDatabase();
    await lockSchemas(db, [SCHEMA]);
    await prepareSchema(db, SCHEMA);
    await seedSchema(
      { ...defaultSeedDeps(), log: () => undefined },
      { schema: SCHEMA, size: "large" },
    );
    await useSchema(db, SCHEMA);
    world = await buildBigCleaning(db, SCHEMA);
    await db.query("analyze");
    report(
      `big-cleaning event in ${SCHEMA}: ${BIG_CLEANING_SECTIONS} sections, ${BIG_CLEANING_TASKS} tasks, ${world.claims} claims, ${world.done} done, ${world.parents.length} parents with an account`,
    );
  });
  after(async () => {
    await db?.end();
  });

  const count = async (sql: string, values: unknown[] = []) =>
    Number((await db.query(sql, values)).rows[0].count);

  const call = (account: string, sql: string, values: unknown[]) =>
    timingCall(db, SCHEMA, account, sql, values);

  const succeeded = (result: Result) => {
    assert.equal(result.state, "success", JSON.stringify(result));
    assert.equal(result.code, null, JSON.stringify(result));
  };

  /**
   * One warm-up and five measured runs. `prepare` is outside the clock; `act` is the one call that is timed and `check`
   * looks at what it did.
   */
  async function measure<Prepared>(
    label: string,
    limit: number,
    steps: {
      prepare: () => Promise<Prepared>;
      act: (prepared: Prepared) => Promise<Result>;
      check: (result: Result, prepared: Prepared) => Promise<void>;
    },
  ): Promise<void> {
    const times: number[] = [];
    for (let run = 0; run <= RUNS; run += 1) {
      const prepared = await steps.prepare();
      const started = performance.now();
      const result = await steps.act(prepared);
      const elapsed = performance.now() - started;
      await steps.check(result, prepared);
      if (run > 0) times.push(elapsed);
    }
    assert.equal(times.length, RUNS);
    const sorted = [...times].sort((a, b) => a - b);
    const median = sorted[Math.floor(RUNS / 2)]!;
    const worst = sorted[RUNS - 1]!;
    report(
      `${label} on the large seed in ${SCHEMA}: median ${median.toFixed(1)} ms, worst ${worst.toFixed(1)} ms (runs: ${times.map((time) => time.toFixed(1)).join(", ")}; ${RUNS} measured runs after one warm-up, each must be under ${limit} ms)`,
    );
    assert.ok(worst < limit, `${label}: ${worst.toFixed(0)} ms`);
  }

  /** A parents' task of the full list that is not done, with the given places and how many of them are taken. */
  async function openTask(helpers: number, taken: number): Promise<string> {
    const found = await db.query(
      `select t.id from event_checklist_tasks t join event_checklist_sections s on s.id = t.section_id
        where t.event_id = $1 and s.kind = 'parents' and t.done_at is null and t.helpers_needed = $2
          and (select count(*) from checklist_claims c where c.task_id = t.id) = $3
        order by s.position, t.position limit 1`,
      [world.event, helpers, taken],
    );
    assert.equal(found.rowCount, 1, `an open task with ${taken} of ${helpers} places taken`);
    return found.rows[0].id as string;
  }

  const claimsOf = (task: string) =>
    count("select count(*) from checklist_claims where task_id = $1", [task]);

  const claimOf = async (task: string, parent: TimingParent) =>
    (
      await db.query(
        `select id, family_id as family, note, version from checklist_claims
          where task_id = $1 and parent_id = $2`,
        [task, parent.id],
      )
    ).rows[0] as { id: string; family: string; note: string | null; version: number } | undefined;

  const holdsClaim = async (task: string, parent: TimingParent) =>
    (await claimOf(task, parent)) !== undefined;

  /** A parent with no claim on the task. */
  async function freeParent(task: string): Promise<TimingParent> {
    for (const parent of world.parents) {
      if (!(await holdsClaim(task, parent))) return parent;
    }
    throw new Error("every parent already holds this task");
  }

  it("copies the big-cleaning template into an empty checklist under the limit (NFR9.7)", async () => {
    const target = await insertSummerEvent(db, world.organization, "Időmérési üres lista");
    await measure("copy the big-cleaning template", TEMPLATE_LIMIT_MS, {
      prepare: async () => {
        // The sections, tasks and claims go with the checklist head.
        await db.query("delete from event_checklists where event_id = $1", [target]);
        assert.equal(
          await count("select count(*) from event_checklist_sections where event_id = $1", [
            target,
          ]),
          0,
        );
        assert.equal(
          await count("select count(*) from event_checklist_tasks where event_id = $1", [target]),
          0,
        );
      },
      act: () =>
        call(world.superAdmin, "checklist_copy_template($1, $2, $3)", [
          nextKey("copy"),
          target,
          world.template,
        ]),
      check: async (result) => {
        succeeded(result);
        assert.equal(result.reference, target);
        assert.equal(
          await count(
            "select count(*) from event_checklists where event_id = $1 and copied_from_template_id = $2",
            [target, world.template],
          ),
          1,
        );
        assert.equal(
          await count("select count(*) from event_checklist_sections where event_id = $1", [
            target,
          ]),
          BIG_CLEANING_SECTIONS,
        );
        assert.equal(
          await count("select count(*) from event_checklist_tasks where event_id = $1", [target]),
          BIG_CLEANING_TASKS,
        );
      },
    });
  });

  it("takes a task on the full list under the limit (NFR9.8)", async () => {
    const task = await openTask(2, 1);
    const parent = await freeParent(task);
    await measure("take a task", ROW_LIMIT_MS, {
      prepare: async () => {
        await db.query("delete from checklist_claims where task_id = $1 and parent_id = $2", [
          task,
          parent.id,
        ]);
        assert.equal(await claimsOf(task), 1);
      },
      act: () =>
        call(parent.account, "checklist_claim($1, $2, $3, $4)", [
          nextKey("take"),
          task,
          NOTE,
          null,
        ]),
      check: async (result) => {
        succeeded(result);
        assert.deepEqual(await claimOf(task, parent), {
          id: result.reference,
          family: parent.family,
          note: NOTE,
          version: 1,
        });
        assert.equal(await claimsOf(task), 2);
      },
    });
  });

  it("gives a task back on the full list under the limit (NFR9.8)", async () => {
    const task = await openTask(2, 1);
    const parent = await freeParent(task);
    await measure("give a task back", ROW_LIMIT_MS, {
      prepare: async () => {
        assert.equal(await holdsClaim(task, parent), false);
        const added = await db.query(
          `insert into checklist_claims (organization_id, event_id, task_id, parent_id, family_id, note)
           select organization_id, event_id, id, $2, $3, $4 from event_checklist_tasks where id = $1
           returning id`,
          [task, parent.id, parent.family, NOTE],
        );
        assert.equal(await claimsOf(task), 2);
        return added.rows[0].id as string;
      },
      act: (claim) =>
        call(parent.account, "checklist_claim_withdraw($1, $2, $3)", [nextKey("give"), claim, 1]),
      check: async (result, claim) => {
        succeeded(result);
        assert.equal(result.reference, claim);
        assert.equal(
          await count("select count(*) from checklist_claims where id = $1", [claim]),
          0,
        );
        assert.equal(await claimsOf(task), 1);
      },
    });
  });

  it("marks a task done on the full list under the limit (NFR9.8)", async () => {
    const task = await openTask(1, 1);
    const held = await db.query("select parent_id from checklist_claims where task_id = $1", [
      task,
    ]);
    const helper = world.parents.find((parent) => parent.id === held.rows[0].parent_id)!;
    assert.ok(helper, "the task's helper has an account");
    const row = async () =>
      (
        await db.query(
          `select version, done_at is not null as done, done_by_parent_id as "doneBy"
             from event_checklist_tasks where id = $1`,
          [task],
        )
      ).rows[0] as { version: number; done: boolean; doneBy: string | null };
    await measure("mark a task done", ROW_LIMIT_MS, {
      prepare: async () => {
        await db.query(
          "update event_checklist_tasks set done_at = null, done_by_parent_id = null where id = $1",
          [task],
        );
        const before = await row();
        assert.deepEqual([before.done, before.doneBy], [false, null]);
        return before.version;
      },
      act: (version) =>
        call(helper.account, "checklist_task_mark_done($1, $2, $3)", [
          nextKey("done"),
          task,
          version,
        ]),
      check: async (result, version) => {
        succeeded(result);
        assert.equal(result.reference, task);
        assert.deepEqual(await row(), { version: version + 1, done: true, doneBy: helper.id });
      },
    });
  });

  // This case runs last: it replaces the template's sections and tasks, which the cases above do not read.
  it("saves the big-cleaning template whole with a real change under the limit (NFR9.7)", async () => {
    const original = payloadOf(await readTemplate(db, SCHEMA, world.superAdmin, world.template));
    assert.equal(original.sections.length, BIG_CLEANING_SECTIONS);
    assert.equal(
      original.sections.reduce((sum, section) => sum + section.tasks.length, 0),
      BIG_CLEANING_TASKS,
    );
    const changed: TemplatePayload = structuredClone(original);
    changed.description = "Kitalált új leírás az időméréshez";
    changed.sections[0]!.tasks[0]!.title = "Kitalált átnevezett feladat";
    assert.notEqual(changed.description, original.description);
    assert.notEqual(changed.sections[0]!.tasks[0]!.title, original.sections[0]!.tasks[0]!.title);
    const read = () => readTemplate(db, SCHEMA, world.superAdmin, world.template);
    const save = (body: TemplatePayload, version: number) =>
      call(world.superAdmin, "template_save($1, $2::jsonb)", [
        nextKey("save"),
        JSON.stringify({ ...body, id: world.template, expected_version: version }),
      ]);
    await measure("save the big-cleaning template", TEMPLATE_LIMIT_MS, {
      prepare: async (): Promise<TemplateItem> => {
        succeeded(await save(original, (await read()).version));
        const start = await read();
        assert.deepEqual(payloadOf(start), original);
        return start;
      },
      act: (start) => save(changed, start.version),
      check: async (result, start) => {
        succeeded(result);
        assert.equal(result.reference, world.template);
        assert.equal(result.version, start.version + 1);
        const saved = await read();
        assert.equal(saved.version, start.version + 1);
        assert.deepEqual(payloadOf(saved), changed);
        assert.equal(
          await count("select count(*) from checklist_template_tasks where template_id = $1", [
            world.template,
          ]),
          BIG_CLEANING_TASKS,
        );
      },
    });
  });
});
