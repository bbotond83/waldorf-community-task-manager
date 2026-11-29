import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  openDirectoryDatabase,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  uuid,
} from "./directory-support.ts";
import {
  bookRow,
  FAMILY_NO_ACCOUNT_LIB,
  FAMILY_REMOVED,
  PARENT_ROW_NO_ACCOUNT_LIB,
  PARENT_ROW_OTHER_LIB,
  PARENT_ROW_REMOVED,
  seedLibraryWorld,
} from "./library-support.ts";
import {
  afterWaiting,
  assertServiceOnly,
  loadAs,
  removalCall,
  type RemovalKind,
  rowCount,
  serviceCallAndHold,
} from "./migration-support.ts";
import { callAndHold } from "./removal-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";
import { PARENT_F1, SUPER_ADMIN } from "./working-groups-support.ts";

/**
 * The book load's parent owner after U15 (BR180.16, BR180.19, NFR3.3, NFR11.1): a parent without an account may own a
 * loaded book. The fixed list: allowed, refused, out of reach, repeated call, two at once (a second load, and the
 * removal of the owner's family and of the owner in both orders). "Outdated screen" is not applicable: the function is
 * for the service only. The tests of the rest of the load stay in library-for-later-units.test.ts. Names are invented.
 */
const SECOND_PARENT = uuid(9881);
const BOOK = {
  title: "Betöltött mese",
  authors: "Kitalált Szerző",
  owner_parent_id: PARENT_ROW_NO_ACCOUNT_LIB,
};
const SOURCE = "u15:books:a:1";

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`migration book load in ${schema}`, () => {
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
      await seedLibraryWorld(db, schema);
      // A second parent, so one parent of the family can be removed on their own.
      await db.query(
        "insert into parents (id, organization_id, family_id, display_name) values ($1, $2, $3, 'Maradó Márta')",
        [SECOND_PARENT, ORGANIZATION, FAMILY_NO_ACCOUNT_LIB],
      );
    });

    const load = (source = SOURCE, book: unknown = BOOK, options = {}) =>
      loadAs(db, schema, "migration_load_book", source, book, options);
    const books = () => rowCount(db, "books");
    const refused = (answer: Awaited<ReturnType<typeof load>>, reason: string) =>
      assert.deepEqual(
        [answer.state, answer.field, answer.reason],
        ["validation", "owner_parent_id", reason],
        JSON.stringify(answer),
      );

    it("allowed: an active parent without an account owns the loaded book", async () => {
      const answer = await load();
      assert.equal(answer.state, "success", JSON.stringify(answer));
      const row = (await bookRow(db, answer.reference!))!;
      assert.deepEqual([row.owner_parent_id, row.owner_name], [PARENT_ROW_NO_ACCOUNT_LIB, null]);
    });

    it("refused: a removed parent, and an active parent of an archived or anonymised family", async () => {
      refused(await load(SOURCE, { ...BOOK, owner_parent_id: PARENT_ROW_REMOVED }), "not_a_parent");
      await db.query("update parents set status = 'active' where id = $1", [PARENT_ROW_REMOVED]);
      assert.equal(
        await rowCount(db, "families", `id = '${FAMILY_REMOVED}' and status = 'archived'`),
        1,
      );
      refused(await load(SOURCE, { ...BOOK, owner_parent_id: PARENT_ROW_REMOVED }), "not_a_parent");
      assert.equal(await books(), 0);
    });

    it("refused: only the service role may call it", async () => {
      await assertServiceOnly(
        db,
        schema,
        [SUPER_ADMIN, PARENT_F1],
        "migration_load_book($1, $2, $3::jsonb)",
        [SOURCE, ORGANIZATION, JSON.stringify(BOOK)],
      );
      assert.equal(await books(), 0);
    });

    it("out of reach: a parent of another community, an unknown id and a text that is no identifier are refused", async () => {
      refused(await load(SOURCE, { ...BOOK, owner_parent_id: PARENT_ROW_OTHER_LIB }), "unknown");
      refused(await load(SOURCE, BOOK, { organization: OTHER_ORGANIZATION }), "unknown");
      refused(await load(SOURCE, { ...BOOK, owner_parent_id: uuid(1) }), "unknown");
      const malformed = await load(SOURCE, { ...BOOK, owner_parent_id: "nem-azonosito" });
      assert.deepEqual([malformed.state, malformed.field], ["validation", "owner_parent_id"]);
      assert.equal(await books(), 0);
    });

    it("repeated call: a book loaded before the owner's removal still answers replayed", async () => {
      const stored = await load();
      const removal = await removalCall(db, "family", FAMILY_NO_ACCOUNT_LIB, "u15-book-replay");
      const removed = await callFunction(db, schema, removal.account, removal.sql, removal.values);
      assert.equal(removed.state, "success", JSON.stringify(removed));
      const again = await load();
      assert.deepEqual(
        [again.state, again.code, again.reference],
        ["success", "replayed", stored.reference],
      );
      assert.equal(await books(), 1);
    });

    it("two at once: the same book loaded twice at the same moment is stored once (NFR5.2)", async () => {
      const held = await serviceCallAndHold(
        first,
        schema,
        "migration_load_book($1, $2, $3::jsonb)",
        [SOURCE, ORGANIZATION, JSON.stringify(BOOK)],
      );
      const waited = await afterWaiting(db, first, second, () =>
        loadAs(second, schema, "migration_load_book", SOURCE, BOOK),
      );
      assert.equal(held.state, "success", JSON.stringify(held));
      assert.deepEqual([waited.code, waited.reference], ["replayed", held.reference]);
      assert.equal(await books(), 1);
    });

    const subjects: [RemovalKind, string][] = [
      ["family", FAMILY_NO_ACCOUNT_LIB],
      ["parent", PARENT_ROW_NO_ACCOUNT_LIB],
    ];
    for (const [kind, id] of subjects) {
      it(`two at once: a ${kind} removal that comes first makes the waiting load refuse`, async () => {
        const removal = await removalCall(db, kind, id, `u15-book-removal-first-${kind}`);
        const removed = await callAndHold(
          first,
          schema,
          removal.account,
          removal.sql,
          removal.values,
        );
        assert.equal(removed.state, "success", JSON.stringify(removed));
        refused(
          await afterWaiting(db, first, second, () =>
            loadAs(second, schema, "migration_load_book", SOURCE, BOOK),
          ),
          "not_a_parent",
        );
        assert.equal(await books(), 0);
      });

      it(`two at once: a ${kind} removal that comes second waits, then clears the new owner (NFR11.1)`, async () => {
        const held = await serviceCallAndHold(
          first,
          schema,
          "migration_load_book($1, $2, $3::jsonb)",
          [SOURCE, ORGANIZATION, JSON.stringify(BOOK)],
        );
        assert.equal(held.state, "success", JSON.stringify(held));
        const removal = await removalCall(db, kind, id, `u15-book-load-first-${kind}`);
        const removed = await afterWaiting(db, first, second, () =>
          callFunction(second, schema, removal.account, removal.sql, removal.values),
        );
        assert.equal(removed.state, "success", JSON.stringify(removed));
        const row = (await bookRow(db, held.reference!))!;
        assert.deepEqual([row.owner_parent_id, row.owner_name], [null, null]);
      });
    }
  });
}
