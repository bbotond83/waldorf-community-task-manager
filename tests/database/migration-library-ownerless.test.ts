import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  callFunction,
  DIRECTORY_SCHEMAS,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
} from "./directory-support.ts";
import {
  auditRows,
  bookRow,
  caller,
  FAMILY_NO_ACCOUNT_LIB,
  noticeRows,
  PARENT_ROW_NO_ACCOUNT_LIB,
  seedLibraryWorld,
} from "./library-support.ts";
import { loadAs, removalCall, rowCount } from "./migration-support.ts";
import { ensureAccount, uuid } from "./stack-support.ts";
import { PARENT_F1, PARENT_ROW_F2, SUPER_ADMIN } from "./working-groups-support.ts";

/**
 * A book owned by a parent who has no sign-in account yet (U15; BR180.19, which changes BR134.1): the owner has no
 * rights until the account is linked, so a super admin records the return. Every name is invented.
 */
const LATER_ACCOUNT = uuid(9891);

type Page = {
  state: string;
  book: { version: number; owner: { kind: string; display_name: string } };
  caller: Record<string, boolean>;
};

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`library book of an owner without an account in ${schema}`, () => {
    let db: pg.Client;
    let bookId: string;

    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
      await db.end();
    });
    beforeEach(async () => {
      await seedLibraryWorld(db, schema);
      const loaded = await loadAs(db, schema, "migration_load_book", "u15:books:ownerless:1", {
        title: "Gazdás mese",
        authors: "Kitalált Szerző",
        owner_parent_id: PARENT_ROW_NO_ACCOUNT_LIB,
      });
      assert.equal(loaded.state, "success", JSON.stringify(loaded));
      bookId = loaded.reference!;
    });

    const call = caller(() => db, schema);
    const page = async (account: string) =>
      (await call(account, "library_get($1)", [bookId])) as unknown as Page;
    const version = async () => (await bookRow(db, bookId))!.version;
    const borrow = async () =>
      call(PARENT_F1, "library_book_borrow($1, $2, $3, null)", [
        nextKey("u15-borrow"),
        bookId,
        await version(),
      ]);
    const giveBack = async (account: string) =>
      call(account, "library_book_return($1, $2, $3)", [
        nextKey("u15-return"),
        bookId,
        await version(),
      ]);
    const hasRights = async () =>
      (await db.query("select library_owner_has_rights($1) as r", [PARENT_ROW_NO_ACCOUNT_LIB]))
        .rows[0].r as boolean;
    /** Gives the loaded parent a sign-in account and the parent role, as the invitation flow later does. */
    const linkAccount = async () => {
      await ensureAccount(db, { id: LATER_ACCOUNT, organization: ORGANIZATION });
      await db.query("update parents set account_id = $2 where id = $1", [
        PARENT_ROW_NO_ACCOUNT_LIB,
        LATER_ACCOUNT,
      ]);
      await db.query(
        "insert into app_role_grants (subject_id, role, scope_type, scope_id, organization_id) values ($1, 'parent', 'family', $2, $3)",
        [LATER_ACCOUNT, FAMILY_NO_ACCOUNT_LIB, ORGANIZATION],
      );
    };

    it("borrowing works, and the book page offers the return to a super admin only", async () => {
      const loadedPage = await page(SUPER_ADMIN);
      assert.deepEqual(loadedPage.book.owner, {
        kind: "parent",
        display_name: "Fiók Nélküli Fanni",
      });
      const borrowed = await borrow();
      assert.equal(borrowed.state, "success", JSON.stringify(borrowed));
      assert.equal((await page(SUPER_ADMIN)).caller.can_return, true);
      assert.equal((await page(PARENT_F1)).caller.can_return, false);
    });

    it("a super admin records the return, which is audited as an administrator's act", async () => {
      await borrow();
      const returned = await giveBack(SUPER_ADMIN);
      assert.equal(returned.state, "success", JSON.stringify(returned));
      assert.deepEqual(
        (await auditRows(db, "library_book_returned_by_admin")).map((row) => row.target_id),
        [bookId],
      );
    });

    it("another parent cannot record the return", async () => {
      await borrow();
      const refused = await giveBack(PARENT_F1);
      assert.deepEqual([refused.state, refused.code], ["denied", "authorization_denied"]);
      assert.equal(await rowCount(db, "loans", "returned_at is null"), 1);
    });

    it("the owner gets no notice for a borrowing and a return, while a watching parent still does", async () => {
      await borrow();
      await db.query(
        "insert into return_watches (organization_id, book_id, parent_id) values ($1, $2, $3)",
        [ORGANIZATION, bookId, PARENT_ROW_F2],
      );
      await giveBack(SUPER_ADMIN);
      assert.equal(
        await rowCount(db, "notifications", `parent_id = '${PARENT_ROW_NO_ACCOUNT_LIB}'`),
        0,
      );
      assert.equal((await noticeRows(db, PARENT_ROW_F2, "book_returned")).length, 1);
    });

    it("a signed-in command still cannot name a parent without an account as owner", async () => {
      for (const account of [PARENT_F1, SUPER_ADMIN]) {
        const answer = await call(account, "library_book_add($1, $2, $3, $4, $5)", [
          nextKey("u15-add"),
          "Új könyv",
          "Új Szerző",
          null,
          PARENT_ROW_NO_ACCOUNT_LIB,
        ]);
        assert.deepEqual(
          [answer.state, answer.field, answer.reason],
          ["validation", "owner", "not_a_parent"],
          account,
        );
      }
      assert.equal(await rowCount(db, "books", "title = 'Új könyv'"), 0);
    });

    it("an administrator's edit that names no new owner keeps the owner", async () => {
      const changed = await call(SUPER_ADMIN, "library_book_change($1, $2, $3, $4, $5, $6, $7)", [
        nextKey("u15-change"),
        bookId,
        await version(),
        "Javított cím",
        "Kitalált Szerző",
        null,
        null,
      ]);
      assert.equal(changed.state, "success", JSON.stringify(changed));
      assert.equal((await bookRow(db, bookId))!.owner_parent_id, PARENT_ROW_NO_ACCOUNT_LIB);
    });

    it("the owner's rights start once the account is linked", async () => {
      assert.equal(await hasRights(), false);
      await linkAccount();
      assert.equal(await hasRights(), true);
      await borrow();
      assert.equal((await page(SUPER_ADMIN)).caller.can_return, false);
      assert.equal((await page(LATER_ACCOUNT)).caller.can_return, true);
      const refused = await giveBack(SUPER_ADMIN);
      assert.equal(refused.state, "denied", JSON.stringify(refused));
      const returned = await giveBack(LATER_ACCOUNT);
      assert.equal(returned.state, "success", JSON.stringify(returned));
    });

    it("the rights check is granted to no role", async () => {
      const rights = (
        await db.query(
          `select has_function_privilege('anon', f, 'execute') as anon,
                  has_function_privilege('authenticated', f, 'execute') as signed_in,
                  has_function_privilege('service_role', f, 'execute') as service
             from (select $1::regprocedure as f) x`,
          [`${schema}.library_owner_has_rights(uuid)`],
        )
      ).rows[0];
      assert.deepEqual(rights, { anon: false, signed_in: false, service: false });
    });

    it("the family removal still clears the owner (NFR11.1)", async () => {
      const removal = await removalCall(db, "family", FAMILY_NO_ACCOUNT_LIB, "u15-ownerless");
      const removed = await callFunction(db, schema, removal.account, removal.sql, removal.values);
      assert.equal(removed.state, "success", JSON.stringify(removed));
      const row = (await bookRow(db, bookId))!;
      assert.deepEqual([row.owner_parent_id, row.owner_name], [null, null]);
    });
  });
}
