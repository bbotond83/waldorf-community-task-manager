import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  FAMILY_2,
  FAMILY_OTHER,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  PARENT_F1,
  seedCoordinationWorld,
  SUPER_ADMIN,
  TASK_1,
} from "./directory-support.ts";
import {
  familySourceKey,
  fingerprintOf,
  OTHER_CHECK_VALUE,
  TEST_CHECK_VALUE,
} from "./fingerprint-support.ts";
import { asServiceRole, callAs } from "./identity-support.ts";
import { afterWaiting, loadAs, rowCount, serviceCallAndHold } from "./migration-support.ts";
import {
  callAndHold,
  familyVersion,
  removeFamily,
  type Result,
  succeeded,
} from "./removal-support.ts";
import { asActor, failureOf, openDatabase, useSchema } from "./stack-support.ts";

/**
 * Data safety U2, FR3: the spreadsheet load never creates a removed family again (BR1.3, BR1.4, BR2.1 to BR2.5, BR3.1
 * to BR3.3; NFR1, NFR2). The fixed list per rule of the functional design's test table. "Outdated screen" does not
 * apply to the load and the key check: they have no screen and take no record version. Every name, address and key
 * here is invented.
 */
const LOADED_NAME = "Kitalált Betöltött család";
const RENAMED = "Kitalált Átnevezett család";
const loadedFamily = (name = LOADED_NAME, email = "u2.fp.anna@example.test") => ({
  display_name: name,
  parents: [{ display_name: "Kitalált Anna", email }],
  children: [{ display_name: "Kitalált Gyerek" }],
});

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`family fingerprint block in ${schema}`, () => {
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
      await second.query("rollback");
      await seedCoordinationWorld(db, schema);
    });

    const load = (name: string, checkValue: string | null = TEST_CHECK_VALUE, email?: string) =>
      loadAs(
        db,
        schema,
        "migration_load_family",
        familySourceKey(name),
        loadedFamily(name, email),
        {
          checkValue,
        },
      );
    const keyCheck = (value: string | null, client = db) =>
      callAs(client, schema, asServiceRole, "migration_load_key_check($1)", [value]);
    const blocked = async () =>
      (
        await db.query("select fingerprint from blocked_family_names order by fingerprint")
      ).rows.map((row) => row.fingerprint as string);
    const storedCheck = async () =>
      (await db.query("select check_value from fingerprint_key_check")).rows.map(
        (row) => row.check_value as string,
      );
    const nameOf = async (family: string) =>
      (await db.query("select display_name from families where id = $1", [family])).rows[0]
        .display_name as string;
    const aged = (family: string) =>
      db.query("update families set archived_at = now() - interval '40 days' where id = $1", [
        family,
      ]);
    const runSql = "lifecycle_run($1, $2, $3, true, $4, $5)";
    const runValues = async (family: string, checkValue: string | null = TEST_CHECK_VALUE) => [
      nextKey("fp-run"),
      family,
      await familyVersion(db, family),
      checkValue,
      fingerprintOf(await nameOf(family)),
    ];
    const run = async (family: string, checkValue: string | null = TEST_CHECK_VALUE) =>
      callFunction(db, schema, SUPER_ADMIN, runSql, await runValues(family, checkValue));
    /** Removes a family with the real command and lets the 30 days pass. */
    const removedLongAgo = async (family: string) => {
      succeeded(await removeFamily(db, schema, family));
      await aged(family);
    };
    /** Gives a family a place, so the run anonymises it instead of deleting it. */
    const withPlace = (family: string) =>
      db.query(
        `insert into assignments (organization_id, task_id, family_id, source, status)
         values ($1, $2, $3, 'admin_assign', 'removed')`,
        [ORGANIZATION, TASK_1, family],
      );

    // ---- Key check (BR1.3, BR1.4) ----

    it("key check, allowed and repeated: the first value is stored, the same value passes again and again", async () => {
      assert.deepEqual(await storedCheck(), []);
      assert.equal((await keyCheck(TEST_CHECK_VALUE)).state, "success");
      assert.equal((await keyCheck(TEST_CHECK_VALUE)).state, "success");
      assert.deepEqual(await storedCheck(), [TEST_CHECK_VALUE]);
    });

    it("key check, refused: a different, missing or malformed value answers FINGERPRINT_KEY_MISMATCH and writes nothing", async () => {
      succeeded(await keyCheck(TEST_CHECK_VALUE));
      for (const value of [OTHER_CHECK_VALUE, null, "abc", TEST_CHECK_VALUE.toUpperCase()]) {
        const answer = await keyCheck(value);
        assert.deepEqual([answer.state, answer.code], ["conflict", "FINGERPRINT_KEY_MISMATCH"]);
      }
      assert.deepEqual(await storedCheck(), [TEST_CHECK_VALUE]);
      const refusedLoad = await load(LOADED_NAME, OTHER_CHECK_VALUE);
      assert.deepEqual(
        [refusedLoad.state, refusedLoad.code],
        ["conflict", "FINGERPRINT_KEY_MISMATCH"],
      );
      assert.equal(await rowCount(db, "migration_loads"), 0);
      assert.equal(await rowCount(db, "families", `display_name = '${LOADED_NAME}'`), 0);
    });

    it("key check, out of reach: a signed-in account or an anonymous caller may not call it", async () => {
      for (const actor of [
        { role: "authenticated" as const, account: SUPER_ADMIN },
        { role: "authenticated" as const, account: PARENT_F1 },
        { role: "anon" as const },
      ]) {
        const failure = await failureOf(() =>
          asActor(db, schema, actor, () =>
            db.query("select migration_load_key_check($1)", [TEST_CHECK_VALUE]),
          ),
        );
        assert.equal(failure?.code, "42501", JSON.stringify(actor));
      }
      assert.deepEqual(await storedCheck(), []);
    });

    for (const [label, held, waiting] of [
      ["the test key first", TEST_CHECK_VALUE, OTHER_CHECK_VALUE],
      ["the other key first", OTHER_CHECK_VALUE, TEST_CHECK_VALUE],
    ] as const) {
      it(`key check, two at once: two first uses with different values, ${label}: one is stored, the other refused`, async () => {
        const holder = await serviceCallAndHold(first, schema, "migration_load_key_check($1)", [
          held,
        ]);
        assert.equal(holder.state, "success");
        const late = await afterWaiting(db, first, second, () => keyCheck(waiting, second));
        assert.deepEqual([late.state, late.code], ["conflict", "FINGERPRINT_KEY_MISMATCH"]);
        assert.deepEqual(await storedCheck(), [held]);
      });
    }

    // ---- Load with block (BR2.3, BR2.5) ----

    it("load, allowed and repeated: an unblocked row loads, and the same key replays the stored family", async () => {
      const loaded = succeeded(await load(LOADED_NAME));
      const again = await load(LOADED_NAME);
      assert.deepEqual(
        [again.state, again.code, again.reference],
        ["success", "replayed", loaded.reference],
      );
      assert.deepEqual(
        (await db.query("select source_key from migration_loads")).rows.map(
          (row) => row.source_key,
        ),
        [familySourceKey(LOADED_NAME)],
        "the load record holds the keyed fingerprint, never a plain hash",
      );
    });

    it("load, refused: a source key not built from a fingerprint is refused", async () => {
      for (const source of ["u15:family:a", `u15:family:${"A".repeat(64)}`, "u15:todo:x"]) {
        const answer = await callAs(
          db,
          schema,
          asServiceRole,
          "migration_load_family($1, $2, $3::jsonb, $4)",
          [source, ORGANIZATION, JSON.stringify(loadedFamily()), TEST_CHECK_VALUE],
        );
        assert.deepEqual([answer.state, answer.code], ["validation", "request_invalid"], source);
      }
      assert.equal(await rowCount(db, "families", `display_name = '${LOADED_NAME}'`), 0);
    });

    it("load, refused: a blocked row answers family_blocked and creates nothing", async () => {
      await db.query(
        "insert into blocked_family_names (organization_id, fingerprint) values ($1, $2)",
        [ORGANIZATION, fingerprintOf(LOADED_NAME)],
      );
      const before = {
        families: await rowCount(db, "families"),
        parents: await rowCount(db, "parents"),
        children: await rowCount(db, "children"),
        invitations: await rowCount(db, "invitations"),
        loads: await rowCount(db, "migration_loads"),
      };
      const answer = await load(LOADED_NAME);
      assert.deepEqual(
        [answer.state, answer.code, answer.reference],
        ["conflict", "family_blocked", null],
      );
      assert.deepEqual(
        {
          families: await rowCount(db, "families"),
          parents: await rowCount(db, "parents"),
          children: await rowCount(db, "children"),
          invitations: await rowCount(db, "invitations"),
          loads: await rowCount(db, "migration_loads"),
        },
        before,
      );
      // Another spelling with the same comparison form is the same name.
      const spelled = await load("  kitalált   BETÖLTÖTT család ");
      assert.equal(spelled.code, "family_blocked");
    });

    it("load, out of reach: a block of another community does not stop this community's load", async () => {
      await db.query(
        "insert into blocked_family_names (organization_id, fingerprint) values ((select id from organizations where id <> $1 limit 1), $2)",
        [ORGANIZATION, fingerprintOf(LOADED_NAME)],
      );
      succeeded(await load(LOADED_NAME));
    });

    // ---- The run blocks both names (BR3.1, BR3.3) ----

    it("run, allowed: deleting a loaded and renamed family blocks the loaded and the current name and deletes the load record", async () => {
      const loaded = succeeded(await load(LOADED_NAME));
      const family = loaded.reference!;
      await db.query("update families set display_name = $2 where id = $1", [family, RENAMED]);
      await removedLongAgo(family);
      const answer = succeeded(await run(family));
      assert.equal(answer.outcome, "deleted");
      assert.deepEqual(
        await blocked(),
        [fingerprintOf(LOADED_NAME), fingerprintOf(RENAMED)].sort(),
      );
      assert.equal(await rowCount(db, "migration_loads"), 0);
      assert.deepEqual(await storedCheck(), [TEST_CHECK_VALUE]);
    });

    it("run, allowed: anonymising a loaded family blocks its name and deletes the load record too (Q2)", async () => {
      const family = succeeded(await load(LOADED_NAME)).reference!;
      await withPlace(family);
      await removedLongAgo(family);
      const answer = succeeded(await run(family));
      assert.equal(answer.outcome, "anonymized");
      assert.deepEqual(await blocked(), [fingerprintOf(LOADED_NAME)]);
      assert.equal(await rowCount(db, "migration_loads"), 0);
    });

    it("run, allowed: a hand-added family blocks its current name; a second family of the same name adds nothing", async () => {
      const name = await nameOf(FAMILY_1);
      await removedLongAgo(FAMILY_1);
      succeeded(await run(FAMILY_1));
      await db.query("update families set display_name = $2 where id = $1", [FAMILY_2, name]);
      await removedLongAgo(FAMILY_2);
      succeeded(await run(FAMILY_2));
      assert.deepEqual(await blocked(), [fingerprintOf(name)]);
    });

    it("run, refused: a missing or different key refuses the run and changes nothing", async () => {
      succeeded(await keyCheck(TEST_CHECK_VALUE));
      const family = succeeded(await load(LOADED_NAME)).reference!;
      await removedLongAgo(family);
      const version = await familyVersion(db, family);
      for (const value of [OTHER_CHECK_VALUE, null]) {
        const answer = await run(family, value);
        assert.deepEqual([answer.state, answer.code], ["conflict", "FINGERPRINT_KEY_MISMATCH"]);
      }
      assert.deepEqual(await blocked(), []);
      assert.equal(await rowCount(db, "migration_loads"), 1);
      assert.equal(await familyVersion(db, family), version);
      assert.equal(await rowCount(db, "families", `id = '${family}' and status = 'archived'`), 1);
      assert.equal(
        await rowCount(
          db,
          "audit_events",
          "action like 'lifecycle.%' and action <> 'lifecycle.family_removed'",
        ),
        0,
      );
    });

    it("run, refused: a current-name fingerprint that is not 64 lower-case hex characters is refused", async () => {
      await removedLongAgo(FAMILY_1);
      const values = await runValues(FAMILY_1);
      for (const fingerprint of [null, "abc", fingerprintOf("x").toUpperCase()]) {
        values[4] = fingerprint;
        values[0] = nextKey("fp-bad");
        const answer = await callFunction(db, schema, SUPER_ADMIN, runSql, values);
        assert.deepEqual([answer.state, answer.code], ["validation", "request_invalid"]);
      }
      assert.deepEqual(await blocked(), []);
    });

    it("run, out of reach: another community's family answers as missing, and a parent may not run it", async () => {
      const foreign = await callFunction(db, schema, SUPER_ADMIN, runSql, [
        nextKey("fp-foreign"),
        FAMILY_OTHER,
        1,
        TEST_CHECK_VALUE,
        fingerprintOf("Idegen család"),
      ]);
      assert.deepEqual([foreign.state, foreign.code], ["validation", "family_not_found"]);
      await removedLongAgo(FAMILY_1);
      const parent = await callFunction(db, schema, PARENT_F1, runSql, await runValues(FAMILY_1));
      assert.equal(parent.state, "denied");
      assert.deepEqual(await blocked(), []);
    });

    it("run, outdated screen: a stale version is refused before the key is checked", async () => {
      await removedLongAgo(FAMILY_1);
      const values = await runValues(FAMILY_1, OTHER_CHECK_VALUE);
      values[2] = (values[2] as number) - 1;
      const answer = await callFunction(db, schema, SUPER_ADMIN, runSql, values);
      assert.deepEqual([answer.state, answer.code], ["invalidated", "LIFECYCLE_STALE"]);
      assert.deepEqual(await blocked(), []);
    });

    it("run, repeated click: the same request key replays and blocks nothing twice", async () => {
      await removedLongAgo(FAMILY_1);
      const values = await runValues(FAMILY_1);
      const firstAnswer = succeeded(await callFunction(db, schema, SUPER_ADMIN, runSql, values));
      const again = await callFunction(db, schema, SUPER_ADMIN, runSql, values);
      assert.deepEqual(
        [again.state, again.code, again.outcome],
        ["success", "replayed", firstAnswer.outcome],
      );
      assert.equal((await blocked()).length, 1);
    });

    // ---- Two at once: load and run on one fingerprint (BR2.5) ----

    it("two at once, the run first: a load of the blocked name waits for the run and is then refused", async () => {
      const name = await nameOf(FAMILY_1);
      await removedLongAgo(FAMILY_1);
      const held = await callAndHold(first, schema, SUPER_ADMIN, runSql, await runValues(FAMILY_1));
      assert.equal(held.state, "success", JSON.stringify(held));
      const late = await afterWaiting(db, first, second, () =>
        loadAs(second, schema, "migration_load_family", familySourceKey(name), loadedFamily(name)),
      );
      assert.deepEqual([late.state, late.code], ["conflict", "family_blocked"]);
      assert.equal(
        await rowCount(db, "families", `display_name = '${name.replaceAll("'", "''")}'`),
        0,
      );
    });

    it("two at once, the load first: the run waits for the load, which keeps its new family, and then blocks the name", async () => {
      const name = await nameOf(FAMILY_1);
      await removedLongAgo(FAMILY_1);
      const values = await runValues(FAMILY_1);
      const loadCall = await serviceCallAndHold(
        first,
        schema,
        "migration_load_family($1, $2, $3::jsonb, $4)",
        [familySourceKey(name), ORGANIZATION, JSON.stringify(loadedFamily(name)), TEST_CHECK_VALUE],
      );
      assert.equal(loadCall.state, "success", JSON.stringify(loadCall));
      const late = await afterWaiting(db, first, second, () =>
        callAndHold(second, schema, SUPER_ADMIN, runSql, values).then(async (result) => {
          await second.query("commit");
          return result;
        }),
      );
      assert.equal(late.state, "success", JSON.stringify(late));
      assert.equal(
        await rowCount(db, "families", `id = '${loadCall.reference}' and status = 'active'`),
        1,
        "the family loaded first is not touched",
      );
      assert.deepEqual(await blocked(), [fingerprintOf(name)]);
    });

    // ---- Direct reads (S4) ----

    it("no application role reads or writes the two new tables directly", async () => {
      await db.query("insert into fingerprint_key_check (check_value) values ($1)", [
        TEST_CHECK_VALUE,
      ]);
      await db.query(
        "insert into blocked_family_names (organization_id, fingerprint) values ($1, $2)",
        [ORGANIZATION, fingerprintOf(LOADED_NAME)],
      );
      for (const actor of [
        { role: "anon" as const },
        { role: "authenticated" as const, account: SUPER_ADMIN },
        { role: "service_role" as const },
      ]) {
        for (const table of ["fingerprint_key_check", "blocked_family_names"]) {
          const failure = await failureOf(() =>
            asActor(db, schema, actor, () => db.query(`select * from ${table}`)),
          );
          assert.equal(failure?.code, "42501", `${actor.role} ${table}`);
        }
      }
    });

    // ---- R-09 at database level, and the rename guard the run depends on (BR3.1) ----

    it("R-09: load, rename, remove, delete, load again: the row is blocked", async () => {
      const family = succeeded(await load(LOADED_NAME)).reference!;
      await db.query("update families set display_name = $2 where id = $1", [family, RENAMED]);
      await removedLongAgo(family);
      assert.equal(succeeded(await run(family)).outcome, "deleted");
      const again = await load(LOADED_NAME, TEST_CHECK_VALUE, "u2.fp.anna2@example.test");
      assert.deepEqual([again.state, again.code], ["conflict", "family_blocked"]);
      const renamed = await load(RENAMED, TEST_CHECK_VALUE, "u2.fp.anna3@example.test");
      assert.equal(renamed.code, "family_blocked", "the current name is blocked too");
    });

    it("R-09: load, remove, anonymise, load again: the row is blocked", async () => {
      const family = succeeded(await load(LOADED_NAME)).reference!;
      await withPlace(family);
      await removedLongAgo(family);
      assert.equal(succeeded(await run(family)).outcome, "anonymized");
      const again = await load(LOADED_NAME, TEST_CHECK_VALUE, "u2.fp.anna2@example.test");
      assert.equal(again.code, "family_blocked");
    });

    it("R-09: a hand-added family removed and run blocks a later load of its name", async () => {
      const name = await nameOf(FAMILY_2);
      await removedLongAgo(FAMILY_2);
      succeeded(await run(FAMILY_2));
      const again = await load(name, TEST_CHECK_VALUE, "u2.fp.anna2@example.test");
      assert.equal(again.code, "family_blocked");
    });

    it("an archived family cannot be saved under a new name, so the run's current name is fixed (BR3.1)", async () => {
      await removedLongAgo(FAMILY_1);
      const before = await nameOf(FAMILY_1);
      const saved: Result = await callFunction(
        db,
        schema,
        SUPER_ADMIN,
        "directory_save($1, $2::jsonb)",
        [
          nextKey("fp-save"),
          JSON.stringify({
            family_id: FAMILY_1,
            expected_version: await familyVersion(db, FAMILY_1),
            display_name: RENAMED,
            parents: [],
            children: [],
          }),
        ],
      );
      assert.deepEqual(
        [saved.state, saved.code, saved.field, saved.reason],
        ["validation", "field_invalid", "family_id", "archived"],
      );
      assert.equal(await nameOf(FAMILY_1), before);
    });
  });
}
