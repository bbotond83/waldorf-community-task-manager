import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  callFunction,
  DIRECTORY_SCHEMAS,
  FAMILY_NO_GROUP,
  nextKey,
  openDirectoryDatabase,
  OTHER_ADMIN,
  SUPER_ADMIN,
} from "./directory-support.ts";
import { RUN_KEY_VALUES } from "./fingerprint-support.ts";
import {
  callAndHold,
  familyVersion,
  removeFamily,
  type Result,
  seedRemovalWorld,
  succeeded,
  waitUntilBlocked,
} from "./removal-support.ts";
import { openDatabase, sessionIdFor, useSchema } from "./stack-support.ts";

/**
 * QA-36-07 (FR7.1 to FR7.5): a removed family can be restored only strictly before archived_at plus 30 days, the same
 * moment the lifecycle's grace period ends. At or after it the restore is refused with RESTORE_WINDOW_PASSED and the
 * family stays archived; the archive screen asks family_restore_window and gets the same answer. The fixed list of
 * must-have tests, by test name prefix: allowed, refused, out of reach, outdated screen, repeated click, two at once.
 *
 * Every time is set by the test relative to the database's own now: "one hour inside" is archived_at = now() - 30 days
 * + 1 hour (719 hours ago on a day without a clock change), "one hour past" is now() - 30 days - 1 hour (721 hours).
 * The exact boundary is tested inside one transaction, where now() does not move.
 */
const FAMILY = FAMILY_NO_GROUP;
const INSIDE = "now() - interval '30 days' + interval '1 hour'";
const PAST = "now() - interval '30 days' - interval '1 hour'";

type Item = { family_id: string; state: string; blockers: string[] };

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`QA-36-07 restore window in ${schema}`, () => {
    let db: pg.Client;

    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
      await db.end();
    });
    beforeEach(async () => {
      await seedRemovalWorld(db, schema);
      succeeded(await removeFamily(db, schema, FAMILY));
    });

    const call = (account: string, sql: string, values: unknown[] = [], client = db) =>
      callFunction(client, schema, account, sql, values);
    const archivedAt = (expression: string) =>
      db.query(`update families set archived_at = ${expression} where id = $1`, [FAMILY]);
    const restore = async (
      account = SUPER_ADMIN,
      options: { key?: string; version?: number; client?: pg.Client } = {},
    ) =>
      call(
        account,
        "family_restore($1, $2, $3)",
        [
          options.key ?? nextKey("qa36-rs"),
          FAMILY,
          options.version ?? (await familyVersion(db, FAMILY)),
        ],
        options.client ?? db,
      );
    const windowOf = (account = SUPER_ADMIN) =>
      call(account, "family_restore_window($1)", [FAMILY]);
    const status = async () =>
      (
        await db.query(
          "select status, archived_at is null as cleared from families where id = $1",
          [FAMILY],
        )
      ).rows[0] as { status: string; cleared: boolean };
    const listed = async () =>
      ((await call(SUPER_ADMIN, "lifecycle_list(null)")).items as Item[]).find(
        (item) => item.family_id === FAMILY,
      );
    const run = (version: number, client: pg.Client, key = nextKey("qa36-run")) =>
      callAndHold(client, schema, SUPER_ADMIN, "lifecycle_run($1, $2, $3, true, $4, $5, null)", [
        key,
        FAMILY,
        version,
        ...RUN_KEY_VALUES,
      ]);

    it("allowed: a family removed one hour inside the window (719 h) is offered the restore and is restored (FR7.1, FR7.3)", async () => {
      await archivedAt(INSIDE);
      const answer = await windowOf();
      assert.deepEqual([answer.state, answer.restore_allowed], ["success", true]);
      assert.deepEqual((await listed())?.blockers, ["grace_period"], "the lifecycle still waits");
      const result = await restore();
      assert.equal(result.state, "success", JSON.stringify(result));
      assert.deepEqual(await status(), { status: "active", cleared: true });
    });

    it("refused: a family removed one hour past the window (721 h) is refused with RESTORE_WINDOW_PASSED and stays archived (FR7.1, FR7.3, FR7.5)", async () => {
      await archivedAt(PAST);
      const answer = await windowOf();
      assert.deepEqual([answer.state, answer.restore_allowed], ["success", false]);
      const result = await restore();
      assert.deepEqual([result.state, result.code], ["conflict", "RESTORE_WINDOW_PASSED"]);
      assert.deepEqual(await status(), { status: "archived", cleared: false });
      assert.deepEqual((await listed())?.blockers, [], "the lifecycle may run it now");
    });

    it("refused: at exactly archived_at plus 30 days the restore is refused, and the same family is eligible for the lifecycle at that moment (FR7.1)", async () => {
      const client = await openDatabase();
      try {
        await client.query("begin");
        await client.query(`set local search_path to "${schema}", pg_catalog`);
        await client.query(
          "update families set archived_at = now() - interval '30 days' where id = $1",
          [FAMILY],
        );
        const version = (await client.query("select version from families where id = $1", [FAMILY]))
          .rows[0].version as number;
        await client.query("set local role authenticated");
        await client.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({
            sub: SUPER_ADMIN,
            role: "authenticated",
            session_id: sessionIdFor(SUPER_ADMIN),
          }),
        ]);
        await client.query("select set_config('request.jwt.claim.sub', $1, true)", [SUPER_ADMIN]);
        const one = async (sql: string, values: unknown[]) =>
          (await client.query(`select (${sql}) as r`, values)).rows[0].r as Result;
        const windowAnswer = await one("family_restore_window($1)", [FAMILY]);
        assert.equal(windowAnswer.restore_allowed, false, "the screen offers no restore");
        const restored = await one("family_restore($1, $2, $3)", [
          nextKey("qa36-edge"),
          FAMILY,
          version,
        ]);
        assert.deepEqual([restored.state, restored.code], ["conflict", "RESTORE_WINDOW_PASSED"]);
        const items = (await one("lifecycle_list(null)", [])).items as Item[];
        const item = items.find((entry) => entry.family_id === FAMILY);
        assert.ok(item && item.state !== "blocked", JSON.stringify(item));
        assert.deepEqual(item.blockers, [], "no grace period at the same moment");
      } finally {
        await client.query("rollback");
        await client.end();
      }
    });

    it("out of reach: a group administrator and another community's super admin can neither restore nor ask the window, and the family stays archived (FR7.4)", async () => {
      await archivedAt(INSIDE);
      const byGroupAdmin = await restore(ADMIN_G1);
      assert.deepEqual([byGroupAdmin.state, byGroupAdmin.code], ["denied", "authorization_denied"]);
      assert.deepEqual(
        [(await windowOf(ADMIN_G1)).state, (await windowOf(ADMIN_G1)).restore_allowed],
        ["denied", undefined],
      );
      const byOther = await restore(OTHER_ADMIN);
      assert.deepEqual([byOther.state, byOther.code], ["validation", "family_not_found"]);
      const otherWindow = await windowOf(OTHER_ADMIN);
      assert.deepEqual([otherWindow.state, otherWindow.code], ["validation", "family_not_found"]);
      assert.deepEqual(await status(), { status: "archived", cleared: false });
    });

    it("outdated screen: a page that offered the restore inside the window, sent after the window passed, is refused and the family stays archived (FR7.5)", async () => {
      await archivedAt(INSIDE);
      assert.equal((await windowOf()).restore_allowed, true, "the page offered the restore");
      // The window passes while the page is open. Time passing does not change the family's version.
      await archivedAt(PAST);
      const result = await restore();
      assert.deepEqual([result.state, result.code], ["conflict", "RESTORE_WINDOW_PASSED"]);
      assert.deepEqual(await status(), { status: "archived", cleared: false });
    });

    it("repeated click: the same restore key twice restores once and replays the answer", async () => {
      await archivedAt(INSIDE);
      const key = nextKey("qa36-again");
      const version = await familyVersion(db, FAMILY);
      assert.equal((await restore(SUPER_ADMIN, { key, version })).state, "success");
      const again = await restore(SUPER_ADMIN, { key, version });
      assert.deepEqual([again.state, again.code], ["success", "replayed"]);
      assert.deepEqual(await status(), { status: "active", cleared: true });
    });

    it("two at once: a lifecycle run and a restore of a family past the window, the run first; only the run succeeds (FR7.2)", async () => {
      await archivedAt(PAST);
      const version = await familyVersion(db, FAMILY);
      const [holder, waiter] = [await openDatabase(), await openDatabase()];
      try {
        await useSchema(holder, schema);
        await useSchema(waiter, schema);
        const held = await run(version, holder);
        assert.equal(held.state, "success", JSON.stringify(held));
        const restoring = restore(SUPER_ADMIN, { version, client: waiter });
        await waitUntilBlocked(db, waiter);
        await holder.query("commit");
        const answer = await restoring;
        assert.notEqual(answer.state, "success", JSON.stringify(answer));
      } finally {
        await holder.query("rollback");
        await holder.end();
        await waiter.end();
      }
    });

    it("two at once: a restore inside the window and a lifecycle run of the same family, the restore first; only the restore succeeds (FR7.2)", async () => {
      await archivedAt(INSIDE);
      const version = await familyVersion(db, FAMILY);
      const [holder, waiter] = [await openDatabase(), await openDatabase()];
      try {
        await useSchema(holder, schema);
        await useSchema(waiter, schema);
        const held = await callAndHold(holder, schema, SUPER_ADMIN, "family_restore($1, $2, $3)", [
          nextKey("qa36-first"),
          FAMILY,
          version,
        ]);
        assert.equal(held.state, "success", JSON.stringify(held));
        const running = call(
          SUPER_ADMIN,
          "lifecycle_run($1, $2, $3, true, $4, $5, null)",
          [nextKey("qa36-run"), FAMILY, version, ...RUN_KEY_VALUES],
          waiter,
        );
        await waitUntilBlocked(db, waiter);
        await holder.query("commit");
        const answer = await running;
        assert.notEqual(answer.state, "success", JSON.stringify(answer));
      } finally {
        await holder.query("rollback");
        await holder.end();
        await waiter.end();
      }
      assert.deepEqual(await status(), { status: "active", cleared: true });
    });
  });
}
