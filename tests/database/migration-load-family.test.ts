import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  ORGANIZATION,
  openDirectoryDatabase,
  OTHER_ORGANIZATION,
  PARENT_F1,
  seedDirectoryWorld,
  SUPER_ADMIN,
} from "./directory-support.ts";
import {
  afterWaiting,
  assertServiceOnly,
  loadAs,
  removalCall,
  rowCount,
  serviceCallAndHold,
} from "./migration-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";

/**
 * The family load of the one-off migration (U15; BR180.7, BR180.16, NFR2.1, NFR3.1, NFR11.1). The fixed list: allowed,
 * refused, out of reach, repeated call, two at once. "Outdated screen" is not applicable: the function is for the
 * service only, has no screen and takes no record version. The tests of the earlier load stay in
 * directory-records.test.ts. Every name and contact here is invented.
 */
const OCCUPATION = "Kitalált asztalos";
const HOBBY = "Kitalált kertészkedés\nés olvasás";
const SUPPORT = "Kitalált sütés az ünnepekre";
const FAMILY = {
  display_name: "Betöltött család",
  parents: [
    {
      display_name: "Betöltött Anna",
      email: "u15.anna@example.test",
      phone: "+36 30 222 3333",
      residence: "Kitaláltfalva",
      occupation: OCCUPATION,
      hobby: HOBBY,
      how_i_support: SUPPORT,
    },
    { display_name: "Betöltött Béla", email: "u15.bela@example.test" },
  ],
  children: [{ display_name: "Betöltött Gyerek" }],
};
const withFirstParent = (fields: Record<string, unknown>) => ({
  ...FAMILY,
  parents: [{ ...FAMILY.parents[0]!, ...fields }, FAMILY.parents[1]!],
});

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`migration family load in ${schema}`, () => {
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
    });

    const load = (source: string, family: unknown, options = {}) =>
      loadAs(db, schema, "migration_load_family", source, family, options);
    const loadedProfiles = async (family: string) =>
      (
        await db.query(
          `select p.display_name, p.account_id, pp.occupation, pp.hobby, pp.how_i_support,
                  pp.sharing_consent, pp.consent_changed_at
             from parent_profiles pp join parents p on p.id = pp.parent_id
            where p.family_id = $1 order by p.display_name`,
          [family],
        )
      ).rows;
    const loadedFamilies = () => rowCount(db, "families", "display_name = 'Betöltött család'");

    it("allowed: stores the three optional profile details, line breaks kept, with sharing off and no invitation (BR180.7)", async () => {
      const answer = await load("u15:family:a", FAMILY);
      assert.equal(answer.state, "success", JSON.stringify(answer));
      assert.deepEqual(await loadedProfiles(answer.reference!), [
        {
          display_name: "Betöltött Anna",
          account_id: null,
          occupation: OCCUPATION,
          hobby: HOBBY,
          how_i_support: SUPPORT,
          sharing_consent: false,
          consent_changed_at: null,
        },
        {
          display_name: "Betöltött Béla",
          account_id: null,
          occupation: null,
          hobby: null,
          how_i_support: null,
          sharing_consent: false,
          consent_changed_at: null,
        },
      ]);
      assert.equal(await rowCount(db, "invitations", "email like 'u15.%'"), 0);
    });

    it("allowed: a sharing choice sent in the payload is never stored (NFR2.1)", async () => {
      const answer = await load("u15:family:share", withFirstParent({ sharing_consent: true }));
      assert.equal(answer.state, "success", JSON.stringify(answer));
      assert.deepEqual(
        (await loadedProfiles(answer.reference!)).map((row) => row.sharing_consent),
        [false, false],
      );
    });

    it("keeps the loaded details hidden from another parent until the parent shares them (NFR2.1)", async () => {
      assert.equal((await load("u15:family:a", FAMILY)).state, "success");
      const list = JSON.stringify(
        await callFunction(db, schema, PARENT_F1, "directory_list()", []),
      );
      assert.ok(list.includes("Betöltött Anna"), "the loaded parent is listed");
      for (const hidden of [OCCUPATION, "Kitalált kertészkedés", SUPPORT, "u15.anna"]) {
        assert.equal(list.includes(hidden), false, hidden);
      }
    });

    it("refused: an over-long or non-text optional detail refuses the whole family, naming the field and never the value", async () => {
      const cases: [string, unknown, string][] = [
        ["occupation", "o".repeat(101), "parents.occupation"],
        ["hobby", "h".repeat(201), "parents.hobby"],
        ["how_i_support", "s".repeat(501), "parents.how_i_support"],
        ["occupation", 12345, "parents.occupation"],
        ["hobby", ["Kitalált"], "parents.hobby"],
      ];
      for (const [key, value, field] of cases) {
        const answer = await load("u15:family:bad", withFirstParent({ [key]: value }));
        assert.deepEqual([answer.state, answer.field], ["validation", field], key);
        assert.equal(JSON.stringify(answer).includes(String(value)), false);
      }
      assert.equal(await loadedFamilies(), 0);
      assert.equal(await rowCount(db, "migration_loads"), 0);
    });

    it("allowed at the limits: 100, 200 and 500 characters are stored whole", async () => {
      const answer = await load(
        "u15:family:limit",
        withFirstParent({
          occupation: "o".repeat(100),
          hobby: "h".repeat(200),
          how_i_support: "s".repeat(500),
        }),
      );
      assert.equal(answer.state, "success", JSON.stringify(answer));
      const [row] = await loadedProfiles(answer.reference!);
      assert.deepEqual(
        [row.occupation.length, row.hobby.length, row.how_i_support.length],
        [100, 200, 500],
      );
    });

    it("refused: only the service role may call it", async () => {
      await assertServiceOnly(
        db,
        schema,
        [SUPER_ADMIN, PARENT_F1],
        "migration_load_family($1, $2, $3::jsonb)",
        ["u15:family:a", ORGANIZATION, JSON.stringify(FAMILY)],
      );
      assert.equal(await loadedFamilies(), 0);
    });

    it("out of reach: a changed answer names the stored family only to the community that stored it (BR180.16)", async () => {
      const stored = await load("u15:family:a", FAMILY);
      const changed = await load("u15:family:a", { ...FAMILY, display_name: "Másik" });
      assert.deepEqual(
        [changed.state, changed.code, changed.reference],
        ["conflict", "idempotency_key_reused", stored.reference],
      );
      for (const payload of [FAMILY, { ...FAMILY, display_name: "Másik" }]) {
        const foreign = await load("u15:family:a", payload, { organization: OTHER_ORGANIZATION });
        assert.deepEqual(
          [foreign.state, foreign.code, foreign.reference],
          ["conflict", "idempotency_key_reused", null],
        );
      }
      assert.equal(
        await rowCount(db, "families", "display_name in ('Betöltött család','Másik')"),
        1,
      );
    });

    it("repeated call: stores nothing twice and updates nothing", async () => {
      const stored = await load("u15:family:a", FAMILY);
      const again = await load("u15:family:a", FAMILY);
      assert.deepEqual(
        [again.state, again.code, again.reference],
        ["success", "replayed", stored.reference],
      );
      await load("u15:family:a", withFirstParent({ occupation: "Kitalált pék" }));
      assert.equal(await loadedFamilies(), 1);
      assert.equal((await loadedProfiles(stored.reference!))[0].occupation, OCCUPATION);
    });

    it("two at once: the same family loaded twice at the same moment is stored once (NFR5.2)", async () => {
      const values = ["u15:family:a", ORGANIZATION, JSON.stringify(FAMILY)];
      const held = await serviceCallAndHold(
        first,
        schema,
        "migration_load_family($1, $2, $3::jsonb)",
        values,
      );
      const waited = await afterWaiting(db, first, second, () =>
        loadAs(second, schema, "migration_load_family", "u15:family:a", FAMILY),
      );
      assert.equal(held.state, "success", JSON.stringify(held));
      assert.deepEqual(
        [waited.state, waited.code, waited.reference],
        ["success", "replayed", held.reference],
      );
      assert.equal(await loadedFamilies(), 1);
    });

    it("two at once: two families claiming one address at the same moment store only the first", async () => {
      const held = await serviceCallAndHold(
        first,
        schema,
        "migration_load_family($1, $2, $3::jsonb)",
        ["u15:family:a", ORGANIZATION, JSON.stringify(FAMILY)],
      );
      const waited = await afterWaiting(db, first, second, () =>
        loadAs(second, schema, "migration_load_family", "u15:family:b", {
          ...FAMILY,
          display_name: "Második család",
        }),
      );
      assert.equal(held.state, "success", JSON.stringify(held));
      assert.deepEqual([waited.state, waited.code], ["validation", "EMAIL_UNAVAILABLE"]);
      assert.equal(await rowCount(db, "families", "display_name = 'Második család'"), 0);
    });

    it("is covered by the family removal: the loaded details are cleared and the key still names the family (NFR11.1)", async () => {
      const stored = await load("u15:family:a", FAMILY);
      const removal = await removalCall(db, "family", stored.reference!, "u15-remove-loaded");
      const removed = await callFunction(db, schema, removal.account, removal.sql, removal.values);
      assert.equal(removed.state, "success", JSON.stringify(removed));
      for (const row of await loadedProfiles(stored.reference!)) {
        assert.deepEqual(
          [row.occupation, row.hobby, row.how_i_support, row.sharing_consent],
          [null, null, null, false],
        );
      }
      const again = await load("u15:family:a", FAMILY);
      assert.deepEqual([again.code, again.reference], ["replayed", stored.reference]);
      assert.equal(
        await rowCount(
          db,
          "parents",
          "status = 'active' and family_id = '" + stored.reference + "'",
        ),
        0,
      );
    });
  });
}
