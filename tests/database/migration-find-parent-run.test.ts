import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  FAMILY_2,
  FAMILY_OTHER,
  openDirectoryDatabase,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  PARENT_F1,
  PARENT_ROW_OTHER,
  seedDirectoryWorld,
  SUPER_ADMIN,
  uuid,
} from "./directory-support.ts";
import { asServiceRole, callAs } from "./identity-support.ts";
import {
  assertServiceOnly,
  removalCall,
  rowCount,
  serviceCallAndHold,
} from "./migration-support.ts";
import { callAndHold } from "./removal-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";

/**
 * The two new service-only functions of the one-off load: the parent lookup (BR180.16) and the run record (BR180.15,
 * NFR4.1), with the fixed list for each: allowed, refused, out of reach, repeated call, two at once. "Outdated screen"
 * is not applicable: neither has a screen or takes a record version. Every name is invented.
 */
const LOOKED_UP = uuid(9871);
const NAME = "Őrfi Ágnes Éva";
const COUNTS = "families:20.1.0.2_todo:200.0.3_books:100.0.1";
const NBSP = String.fromCharCode(0x00a0);
const NARROW_NBSP = String.fromCharCode(0x202f);

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`migration parent lookup and run record in ${schema}`, () => {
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
      await seedDirectoryWorld(db, schema);
      await addParent(LOOKED_UP, FAMILY_2, NAME);
    });

    const addParent = (id: string, family: string, name: string, org: string = ORGANIZATION) =>
      db.query(
        "insert into parents (id, organization_id, family_id, display_name) values ($1, $2, $3, $4)",
        [id, org, family, name],
      );
    const find = (name: string | null, org: string | null = ORGANIZATION, client = db) =>
      callAs(client, schema, asServiceRole, "migration_find_parent($1, $2)", [org, name]);
    const found = { state: "success", reference: LOOKED_UP, code: null };
    const notSingle = { state: "success", reference: null, code: "parent_not_single" };
    const record = (counts: string | null, org: string | null = ORGANIZATION, client = db) =>
      callAs(client, schema, asServiceRole, "migration_record_run($1, $2)", [org, counts]);
    const runs = () => rowCount(db, "audit_events", "action = 'migration.run'");

    it("lookup allowed: finds one active parent without an account, and answers with nothing but the envelope", async () => {
      assert.deepEqual(await find(NAME), found);
    });

    it("lookup allowed: compares in NFC, ignoring case and white space, line breaks and non-breaking spaces included (BR180.18)", async () => {
      const spellings = [
        "ŐRFI ÁGNES ÉVA",
        "  őrfi\tágnes   éva ",
        "Őrfi\nÁgnes\r\nÉva",
        `Őrfi${NBSP}Ágnes${NARROW_NBSP}Éva${NBSP}`,
        NAME.normalize("NFD"),
      ];
      for (const spelling of spellings) {
        assert.deepEqual(await find(spelling), found, JSON.stringify(spelling));
      }
      await db.query("update parents set display_name = $2 where id = $1", [
        LOOKED_UP,
        `  ${NAME.normalize("NFD").replace(" ", `${NBSP} `)}`,
      ]);
      assert.deepEqual(await find(NAME), found, "the stored name is compared the same way");
    });

    it("lookup: accents are kept, so a name without them or only part of a name matches nobody", async () => {
      for (const name of ["Orfi Agnes Eva", "Őrfi Ágnes", "Őrfi Ágnes Éva Mária", "%", "Őrfi%"]) {
        assert.deepEqual(await find(name), notSingle, name);
      }
    });

    it("lookup: two active parents with one name are not single, and a removed one does not count", async () => {
      await addParent(uuid(9872), FAMILY_1, NAME.toUpperCase());
      assert.deepEqual(await find(NAME), notSingle);
      await db.query("update parents set status = 'archived' where id = $1", [uuid(9872)]);
      assert.deepEqual(await find(NAME), found);
    });

    it("lookup out of reach: a parent of an archived family and of another community is not found", async () => {
      await db.query("update families set status = 'archived', archived_at = now() where id = $1", [
        FAMILY_2,
      ]);
      assert.deepEqual(await find(NAME), notSingle);
      const foreignName = (
        await db.query("select display_name from parents where id = $1", [PARENT_ROW_OTHER])
      ).rows[0].display_name as string;
      assert.deepEqual(await find(foreignName), notSingle);
      assert.equal((await find(foreignName, OTHER_ORGANIZATION)).reference, PARENT_ROW_OTHER);
      await addParent(uuid(9873), FAMILY_OTHER, "Határon Túli Kata", OTHER_ORGANIZATION);
      assert.deepEqual(await find("Határon Túli Kata"), notSingle);
    });

    it("lookup refused: an empty or over-long name and an unknown or missing community are request_invalid", async () => {
      const requests: [string | null, string | null][] = [
        [ORGANIZATION, ""],
        [ORGANIZATION, ` \n${NBSP} `],
        [ORGANIZATION, null],
        [ORGANIZATION, "n".repeat(201)],
        [uuid(1), NAME],
        [null, NAME],
      ];
      for (const [org, name] of requests) {
        const answer = await find(name, org);
        assert.deepEqual(answer, { state: "validation", reference: null, code: "request_invalid" });
      }
      assert.deepEqual(await find("n".repeat(200)), notSingle);
    });

    it("lookup refused: only the service role may call it, and the comparison helper is nobody's", async () => {
      await assertServiceOnly(
        db,
        schema,
        [SUPER_ADMIN, PARENT_F1],
        "migration_find_parent($1, $2)",
        [ORGANIZATION, NAME],
      );
      const rights = (
        await db.query(
          "select has_function_privilege('service_role', $1::regprocedure, 'execute') as service",
          [`${schema}.migration_comparison_name(text)`],
        )
      ).rows[0];
      assert.equal(rights.service, false);
    });

    it("lookup repeated and two at once: it changes nothing, and during an open removal still sees the committed state", async () => {
      const [a, b] = await Promise.all([find(NAME), find(NAME, ORGANIZATION, second)]);
      assert.deepEqual([a, b, await find(NAME)], [found, found, found]);
      await addParent(uuid(9874), FAMILY_2, "Maradó Szülő");
      const removal = await removalCall(db, "parent", LOOKED_UP, "u15-find-during-removal");
      await callAndHold(first, schema, removal.account, removal.sql, removal.values);
      assert.deepEqual(await find(NAME, ORGANIZATION, second), found);
      await first.query("commit");
      assert.deepEqual(await find(NAME), notSingle);
    });

    it("run record allowed: one migration.run entry aimed at the community, holding the counts only (NFR4.1)", async () => {
      const answer = await record(COUNTS);
      assert.equal(answer.state, "success", JSON.stringify(answer));
      const rows = (
        await db.query(
          `select id, action, target_type, target_id, organization_id, group_id, outcome, details
             from audit_events where action = 'migration.run'`,
        )
      ).rows;
      assert.deepEqual(rows, [
        {
          id: answer.reference,
          action: "migration.run",
          target_type: "community",
          target_id: ORGANIZATION,
          organization_id: ORGANIZATION,
          group_id: null,
          outcome: "success",
          details: COUNTS,
        },
      ]);
    });

    it("run record refused: any other text is request_invalid and writes nothing", async () => {
      const texts = [
        null,
        "",
        `${COUNTS}\n`,
        ` ${COUNTS}`,
        `${COUNTS}_extra:1`,
        `${COUNTS}.4`,
        "families:1.2.3_todo:1.2.3_books:1.2.3",
        "families:1.2.3.4_todo:1.2.3.4_books:1.2.3",
        "families:1.2.3.4_todo:1.2.3_books:1.2.-3",
        "families:a.2.3.4_todo:1.2.3_books:1.2.3",
        "families:1:2.3.4_todo:1.2.3_books:1.2.3",
        "kitalalt.nev",
        `families:1.2.3.4_todo:1.2.3_books:1.2.${"3".repeat(500)}`,
      ];
      for (const text of texts) {
        const answer = await record(text);
        assert.deepEqual(
          [answer.state, answer.code],
          ["validation", "request_invalid"],
          String(text),
        );
      }
      assert.equal(await runs(), 0);
    });

    it("run record out of reach and refused callers: an unknown community and every signed-in or anonymous caller write nothing", async () => {
      for (const org of [uuid(1), null]) {
        assert.equal((await record(COUNTS, org)).code, "request_invalid");
      }
      await assertServiceOnly(
        db,
        schema,
        [SUPER_ADMIN, PARENT_F1],
        "migration_record_run($1, $2)",
        [ORGANIZATION, COUNTS],
      );
      assert.equal(await runs(), 0);
    });

    it("run record repeated and two at once: every run gets its own entry, with no wait and no lost one", async () => {
      const held = await serviceCallAndHold(first, schema, "migration_record_run($1, $2)", [
        ORGANIZATION,
        COUNTS,
      ]);
      const other = await record(COUNTS, ORGANIZATION, second);
      await first.query("commit");
      const repeated = await record(COUNTS);
      assert.equal(new Set([held.reference, other.reference, repeated.reference]).size, 3);
      assert.equal(await runs(), 3);
    });
  });
}
