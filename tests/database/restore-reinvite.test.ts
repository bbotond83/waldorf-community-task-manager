import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import {
  ADMIN_G1,
  callAs,
  callFunction,
  DIRECTORY_SCHEMAS,
  FAMILY_1,
  FAMILY_2,
  nextKey,
  openDirectoryDatabase,
  ORGANIZATION,
  OTHER_ADMIN,
  PARENT_F2,
  PARENT_ROW_F2,
  SUPER_ADMIN,
} from "./directory-support.ts";
import { fingerprintOf, TEST_CHECK_VALUE } from "./fingerprint-support.ts";
import { asServiceRole, emailHashFor, tokenHashFor } from "./identity-support.ts";
import { serviceCallAndHold } from "./migration-support.ts";
import {
  callAndHold,
  familyVersion,
  parentVersion,
  removeFamily,
  type Result,
  seedRemovalWorld,
  succeeded,
  waitUntilBlocked,
} from "./removal-support.ts";
import { openDatabase, useSchema } from "./stack-support.ts";

/**
 * Data safety U2, FR4: a restored family's member signs in again only through a new invitation at their address, and
 * gets their own account back (BR4.1 to BR4.5; NFR1, NFR2). The fixed list per rule of the functional design's test
 * table. The database half only: setting the password and lifting the ban are the server's steps
 * (src/identity/invitations.ts). Every name and address is invented.
 */
const MEMBER_EMAIL = "u2.rr.member@example.test";
const NEW_EMAIL = "u2.rr.uj@example.test";

for (const schema of DIRECTORY_SCHEMAS) {
  describe(`restore and re-invitation in ${schema}`, () => {
    let db: pg.Client;
    let first: pg.Client;
    let second: pg.Client;
    let member: string;
    let memberParent: string;

    before(async () => {
      db = await openDirectoryDatabase(schema);
      first = await openDatabase();
      second = await openDatabase();
      await useSchema(first, schema);
      await useSchema(second, schema);
    });
    after(async () => {
      await db.query("delete from auth.users where email like 'u2.rr.%@example.test'");
      await Promise.all([db.end(), first.end(), second.end()]);
    });
    beforeEach(async () => {
      await first.query("rollback");
      await second.query("rollback");
      await seedRemovalWorld(db, schema);
      await db.query("delete from auth.users where email like 'u2.rr.%@example.test'");
      ({ account: member, parent: memberParent } = await addMember(MEMBER_EMAIL));
    });

    const fn = (account: string, sql: string, values: unknown[] = [], client = db) =>
      callFunction(client, schema, account, sql, values);
    const service = (sql: string, values: unknown[] = [], client = db) =>
      callAs(client, schema, asServiceRole, sql, values);

    /** One more parent of the first family, with its own invented sign-in user and account. */
    async function addMember(email: string): Promise<{ account: string; parent: string }> {
      const account = randomUUID();
      await db.query(
        `insert into auth.users (id, aud, role, email, created_at, updated_at)
         values ($1, 'authenticated', 'authenticated', $2, now() - interval '1 day', now())`,
        [account, email],
      );
      await db.query(
        `insert into accounts (id, email, organization_id, status, created_at)
         values ($1, $2, $3, 'active', now() - interval '1 day')`,
        [account, email, ORGANIZATION],
      );
      const parent = randomUUID();
      await db.query(
        "insert into parents (id, organization_id, family_id, display_name, account_id) values ($1, $2, $3, 'Kitalált Tag', $4)",
        [parent, ORGANIZATION, FAMILY_1, account],
      );
      await db.query(
        "insert into parent_profiles (parent_id, organization_id, email_on_record) values ($1, $2, $3)",
        [parent, ORGANIZATION, email],
      );
      await db.query(
        `insert into app_role_grants (subject_id, role, scope_type, scope_id, organization_id, granted_by_account_id)
         values ($1, 'parent', 'family', $2, $3, $4)`,
        [account, FAMILY_1, ORGANIZATION, SUPER_ADMIN],
      );
      return { account, parent };
    }
    const one = async (sql: string, values: unknown[] = []) =>
      (await db.query(sql, values)).rows[0] as Record<string, unknown> | undefined;
    const count = async (sql: string, values: unknown[] = []) =>
      (await db.query(`select count(*)::int as n from ${sql}`, values)).rows[0].n as number;
    const accessVersion = async (account: string) =>
      ((
        await one(
          "select authorization_version from app_authorization_versions where subject_id = $1",
          [account],
        )
      )?.authorization_version ?? 0) as number;
    const restore = async () =>
      succeeded(
        await fn(SUPER_ADMIN, "family_restore($1, $2, $3)", [
          nextKey("rr-rs"),
          FAMILY_1,
          await familyVersion(db, FAMILY_1),
        ]),
      );
    /** Removes and restores the first family, then enters the member's address again (the removal cleared it). */
    const removeAndRestore = async () => {
      succeeded(await removeFamily(db, schema));
      await restore();
      succeeded(await editAddress(memberParent, MEMBER_EMAIL));
    };
    /** A parent of the second family without an account. */
    async function otherParent(): Promise<string> {
      const parent = randomUUID();
      await db.query(
        "insert into parents (id, organization_id, family_id, display_name) values ($1, $2, $3, 'Kitalált Másik')",
        [parent, ORGANIZATION, FAMILY_2],
      );
      await db.query(
        "insert into parent_profiles (parent_id, organization_id, email_on_record) values ($1, $2, 'u2.rr.masik@example.test')",
        [parent, ORGANIZATION],
      );
      return parent;
    }
    /** Sends an invitation to the parent's address on record; returns the token label. */
    const invite = async (parent = memberParent, label = `rr-${randomUUID()}`) => {
      const sent = await fn(SUPER_ADMIN, "invitation_send($1, $2, $3, $4)", [
        nextKey("rr-inv"),
        parent,
        tokenHashFor(label),
        emailHashFor(label),
      ]);
      return { sent, label };
    };
    const reserve = (label: string, key = nextKey("rr-rv"), client = db) =>
      service("invitation_reserve($1, $2)", [key, tokenHashFor(label)], client);
    const accept = (invitation: string, user: string, key = nextKey("rr-ac"), client = db) =>
      service("invitation_accept($1, $2, $3)", [key, invitation, user], client);
    const editAddress = async (parent: string, email: string) =>
      fn(SUPER_ADMIN, "parent_edit($1, $2, $3, $4)", [
        nextKey("rr-pe"),
        parent,
        await parentVersion(db, parent),
        JSON.stringify({ email }),
      ]);
    const newSignInUser = async (email: string, invitation: string) => {
      const id = randomUUID();
      await db.query(
        `insert into auth.users (id, aud, role, email, raw_app_meta_data, created_at, updated_at)
         values ($1, 'authenticated', 'authenticated', $2, $3, now(), now())`,
        [id, email, JSON.stringify({ invitation_id: invitation })],
      );
      return id;
    };
    const ban = (account: string, banned: boolean) =>
      db.query(
        `update auth.users set banned_until = ${banned ? "now() + interval '100 years'" : "null"} where id = $1`,
        [account],
      );
    /** The anonymise-or-delete run with the invented test key, after the 30 days. */
    async function runOn(family: string, client = db): Promise<Result> {
      await db.query("update families set archived_at = now() - interval '40 days' where id = $1", [
        family,
      ]);
      const name = (await one("select display_name from families where id = $1", [family]))!
        .display_name as string;
      return fn(
        SUPER_ADMIN,
        "lifecycle_run($1, $2, $3, true, $4, $5)",
        [
          nextKey("rr-run"),
          family,
          await familyVersion(db, family),
          TEST_CHECK_VALUE,
          fingerprintOf(name),
        ],
        client,
      );
    }

    // ---- Restore (BR4.1, BR4.2) ----

    it("restore: accounts stay deactivated, kept links stay and an invitation from before the removal is no longer valid", async () => {
      const old = await invite(memberParent);
      assert.equal(old.sent.state, "conflict", "a parent with an account gets no invitation");
      // An invitation to a member of the first family that was pending when the family was removed.
      const pendingLabel = `rr-pending-${randomUUID()}`;
      const withoutAccount = randomUUID();
      await db.query(
        "insert into parents (id, organization_id, family_id, display_name) values ($1, $2, $3, 'Kitalált Fiók Nélkül')",
        [withoutAccount, ORGANIZATION, FAMILY_1],
      );
      await db.query(
        "insert into parent_profiles (parent_id, organization_id, email_on_record) values ($1, $2, 'u2.rr.nofiok@example.test')",
        [withoutAccount, ORGANIZATION],
      );
      succeeded((await invite(withoutAccount, pendingLabel)).sent);
      await removeAndRestore();
      assert.deepEqual(await one("select status, email from accounts where id = $1", [member]), {
        status: "deactivated",
        email: MEMBER_EMAIL,
      });
      assert.equal(await count("removed_member_accounts where parent_id = $1", [memberParent]), 1);
      assert.equal(
        (await one("select account_id from parents where id = $1", [memberParent]))!.account_id,
        null,
      );
      const stale = await reserve(pendingLabel);
      assert.equal(stale.state, "validation", JSON.stringify(stale));
    });

    // ---- The held address (BR4.3) ----

    it("held address: free for its own restored parent, refused for another parent and before the restore", async () => {
      succeeded(await removeFamily(db, schema));
      const another = await otherParent();
      const early = await editAddress(memberParent, MEMBER_EMAIL);
      assert.notEqual(early.state, "success", "the family is not active yet");
      const other = await editAddress(another, MEMBER_EMAIL);
      assert.deepEqual([other.state, other.code], ["validation", "EMAIL_HELD_BY_REMOVED_FAMILY"]);
      await restore();
      succeeded(await editAddress(memberParent, MEMBER_EMAIL));
      const own = await invite();
      assert.equal(own.sent.state, "success", JSON.stringify(own.sent));
      const stillOther = await editAddress(another, MEMBER_EMAIL);
      assert.equal(stillOther.code, "EMAIL_HELD_BY_REMOVED_FAMILY");
    });

    // ---- Acceptance gives the same account back (BR4.4) ----

    it("acceptance reuse: the kept account comes back active and linked, its link goes and the access version rises", async () => {
      await removeAndRestore();
      const { sent, label } = await invite();
      succeeded(sent);
      const versionBefore = await accessVersion(member);
      const reserved = succeeded(await reserve(label));
      assert.equal(reserved.reuse_user_id, member);
      assert.equal(reserved.orphan_user_id, null);
      const accepted = succeeded(await accept(sent.reference as string, member));
      assert.equal(accepted.reference, member);
      assert.deepEqual(await one("select status, email from accounts where id = $1", [member]), {
        status: "active",
        email: MEMBER_EMAIL,
      });
      assert.equal(
        (await one("select account_id from parents where id = $1", [memberParent]))!.account_id,
        member,
      );
      assert.equal(await count("removed_member_accounts where parent_id = $1", [memberParent]), 0);
      assert.ok((await accessVersion(member)) > versionBefore);
      assert.equal(
        await count(
          "app_role_grants where subject_id = $1 and role = 'parent' and revoked_at is null",
          [member],
        ),
        1,
        "the parent grant is not doubled",
      );
      assert.equal(await count("sign_in_erasures"), 0);
    });

    it("acceptance at a different address: a new account, the old one erased as replaced and its link gone", async () => {
      await removeAndRestore();
      succeeded(await editAddress(memberParent, NEW_EMAIL));
      const { sent, label } = await invite();
      succeeded(sent);
      const reserved = succeeded(await reserve(label));
      assert.equal(reserved.reuse_user_id, null);
      const fresh = await newSignInUser(NEW_EMAIL, sent.reference as string);
      const accepted = succeeded(await accept(sent.reference as string, fresh));
      const erasure = (await one("select id, reason from sign_in_erasures where account_id = $1", [
        member,
      ]))!;
      assert.equal(erasure.reason, "account_replaced");
      assert.deepEqual(accepted.erasures, [{ erasure_id: erasure.id, user_id: member }]);
      assert.deepEqual(await one("select status, email from accounts where id = $1", [member]), {
        status: "deactivated",
        email: `erased-${member}@erased.invalid`,
      });
      assert.equal(
        (await one("select account_id from parents where id = $1", [memberParent]))!.account_id,
        fresh,
      );
      assert.equal(await count("removed_member_accounts"), 4, "only the other members' links stay");
      assert.equal(await count("removed_member_accounts where parent_id = $1", [memberParent]), 0);
      assert.ok(!JSON.stringify(accepted).includes("@"), "the answer names no address");
    });

    it("refused: an expired or revoked invitation is refused as today and the account stays deactivated", async () => {
      await removeAndRestore();
      const expired = await invite();
      succeeded(expired.sent);
      await db.query(
        "update invitations set expires_at = now() - interval '1 minute', created_at = now() - interval '8 days' where id = $1",
        [expired.sent.reference],
      );
      assert.deepEqual(
        [(await reserve(expired.label)).state, (await reserve(expired.label)).code],
        ["validation", "invitation_expired"],
      );
      const revoked = await invite();
      succeeded(revoked.sent);
      await db.query("update invitations set status = 'revoked' where id = $1", [
        revoked.sent.reference,
      ]);
      assert.equal((await reserve(revoked.label)).code, "invitation_not_valid");
      assert.equal(
        (await one("select status from accounts where id = $1", [member]))!.status,
        "deactivated",
      );
      assert.equal(await count("removed_member_accounts where parent_id = $1", [memberParent]), 1);
    });

    it("repeated click: the same key replays; while the account is still banned the invitation answers it again, after that it is spent", async () => {
      await removeAndRestore();
      const { sent, label } = await invite();
      const key = nextKey("rr-same");
      succeeded(await reserve(label, key));
      succeeded(await accept(sent.reference as string, member, key));
      assert.equal((await reserve(label, key)).code, "replayed");
      // The server's password or unban step failed: the sign-in user is still banned.
      await ban(member, true);
      const again = succeeded(await reserve(label));
      assert.deepEqual([again.code, again.reuse_user_id], ["reuse_repeat", member]);
      const repeated = succeeded(await accept(sent.reference as string, member));
      assert.equal(repeated.code, "already_accepted");
      // Someone else's user id never repeats.
      assert.equal((await accept(sent.reference as string, randomUUID())).state, "validation");
      // The unban finished: the invitation is spent and is no second password reset.
      await ban(member, false);
      assert.equal((await reserve(label)).code, "invitation_not_valid");
      assert.equal(
        (await accept(sent.reference as string, member)).code,
        "invitation_not_reserved",
      );
    });

    // ---- Two people at once ----

    for (const order of ["acceptance first", "removal first"] as const) {
      it(`two at once (${order}): an acceptance and a second removal of the family take turns on the family`, async () => {
        await removeAndRestore();
        const { sent, label } = await invite();
        succeeded(await reserve(label));
        const invitation = sent.reference as string;
        if (order === "acceptance first") {
          const held = await serviceCallAndHold(first, schema, "invitation_accept($1, $2, $3)", [
            nextKey("rr-hold"),
            invitation,
            member,
          ]);
          assert.equal(held.state, "success");
          const waiting = removeFamily(second, schema);
          await waitUntilBlocked(db, second);
          await first.query("commit");
          succeeded(await waiting);
          // The removal saw the account linked again and kept a new link for it.
          assert.equal(
            (await one("select account_id from removed_member_accounts where parent_id = $1", [
              memberParent,
            ]))!.account_id,
            member,
          );
          assert.equal(
            (await one("select status from accounts where id = $1", [member]))!.status,
            "deactivated",
          );
        } else {
          const held = await callAndHold(first, schema, SUPER_ADMIN, "family_archive($1, $2, $3)", [
            nextKey("rr-hold"),
            FAMILY_1,
            await familyVersion(db, FAMILY_1),
          ]);
          assert.equal(held.state, "success");
          const waiting = accept(invitation, member, nextKey("rr-wait"), second);
          await waitUntilBlocked(db, second);
          await first.query("commit");
          const seen = await waiting;
          // The removal ended the family's open invitations, so the waiting acceptance finds this one spent.
          assert.deepEqual([seen.state, seen.code], ["validation", "invitation_not_reserved"]);
          assert.notEqual(
            (await one("select status from invitations where id = $1", [invitation]))?.status,
            "accepted",
          );
          assert.equal(
            (await one("select status from accounts where id = $1", [member]))!.status,
            "deactivated",
          );
          assert.equal(
            await count("removed_member_accounts where parent_id = $1", [memberParent]),
            1,
          );
        }
      });
    }

    for (const order of ["while the run is open", "after the run"] as const) {
      it(`two at once (${order}): an invitation to the held address of a family being erased is refused`, async () => {
        succeeded(await removeFamily(db, schema));
        // Another family's parent, without an account, whose address on record was set by hand to the held address
        // (the address check refuses doing it through a command): refused while the run is open (the address is
        // held) and after it (its erasure is pending). The two touch no common row, so neither waits for the other.
        await db.query("update parent_profiles set email_on_record = $1 where parent_id = $2", [
          MEMBER_EMAIL,
          PARENT_ROW_F2,
        ]);
        await db.query("update parents set account_id = null where id = $1", [PARENT_ROW_F2]);
        if (order === "while the run is open") {
          await db.query(
            "update families set archived_at = now() - interval '40 days' where id = $1",
            [FAMILY_1],
          );
          const name = (await one("select display_name from families where id = $1", [FAMILY_1]))!
            .display_name as string;
          const run = await callAndHold(
            first,
            schema,
            SUPER_ADMIN,
            "lifecycle_run($1, $2, $3, true, $4, $5)",
            [
              nextKey("rr-run-hold"),
              FAMILY_1,
              await familyVersion(db, FAMILY_1),
              TEST_CHECK_VALUE,
              fingerprintOf(name),
            ],
          );
          succeeded(run);
          const seen = await invite(PARENT_ROW_F2);
          assert.deepEqual(
            [seen.sent.state, seen.sent.code],
            ["validation", "EMAIL_HELD_BY_REMOVED_FAMILY"],
          );
          await first.query("commit");
        } else {
          succeeded(await runOn(FAMILY_1));
          const seen = await invite(PARENT_ROW_F2);
          assert.deepEqual(
            [seen.sent.state, seen.sent.code],
            ["validation", "EMAIL_ERASURE_PENDING"],
          );
        }
        assert.equal(
          await count("invitations where target_id = $1 and status = 'pending'", [PARENT_ROW_F2]),
          0,
        );
      });
    }

    it("refused and out of reach: only a super admin of the community restores or invites, and only the server accepts", async () => {
      succeeded(await removeFamily(db, schema));
      for (const account of [ADMIN_G1, PARENT_F2, OTHER_ADMIN]) {
        const restored = await fn(account, "family_restore($1, $2, $3)", [
          nextKey("rr-rs-no"),
          FAMILY_1,
          await familyVersion(db, FAMILY_1),
        ]);
        assert.notEqual(restored.state, "success", account);
      }
      await restore();
      succeeded(await editAddress(memberParent, MEMBER_EMAIL));
      for (const account of [ADMIN_G1, PARENT_F2, OTHER_ADMIN]) {
        const sent = await fn(account, "invitation_send($1, $2, $3, $4)", [
          nextKey("rr-inv-no"),
          memberParent,
          tokenHashFor(`rr-no-${account}`),
          emailHashFor(`rr-no-${account}`),
        ]);
        assert.notEqual(sent.state, "success", account);
      }
      const { sent, label } = await invite();
      succeeded(await reserve(label));
      // A signed-in person cannot call the acceptance; it is the server's admin access only.
      const direct = await fn(SUPER_ADMIN, "invitation_accept($1, $2, $3)", [
        nextKey("rr-direct"),
        sent.reference,
        member,
      ]).catch((error: unknown) => ({ state: "error", error }));
      assert.notEqual(direct.state, "success");
      assert.equal(
        (await one("select status from accounts where id = $1", [member]))!.status,
        "deactivated",
      );
    });
  });
}
