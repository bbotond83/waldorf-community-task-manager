import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type pg from "pg";
import { DIRECTORY_SCHEMAS, GROUP_OTHER, openDirectoryDatabase } from "./directory-support.ts";
import { caller, GROUP_EVENT, seedEventWorld } from "./events-support.ts";
import { authenticated } from "./identity-support.ts";
import { asActor, OTHER_ORGANIZATION } from "./stack-support.ts";
import {
  ADMIN_G1,
  FAMILY_ADMIN_G1,
  GROUP_1,
  GROUP_2,
  ORGANIZATION,
  PARENT_ROW_ADMIN_G1,
} from "./working-groups-support.ts";

/**
 * U4 FR8.1 and FR8.2 (BR1.1, BR1.2, NFR5.5) in the database: a coordinator's group-admin grant gives reach over their
 * own group while the account is linked to an active parent in an active family, and no parent grant is needed. The
 * reach ends with the link, the parent, the family or the grant, from the next request. No behaviour changes in U4; these
 * tests pin the rule.
 *
 * The fixed list: allowed (linked, no parent grant); refused (parent archived, family archived, no parent linked); out of
 * reach (another group, another community's group); outdated screen (grant revoked, then the next request); repeated
 * click (read-only checks give the same answer). Two at once: a removal of the linked parent against a coordinator
 * command makes them take turns through the command's standing lock; that is covered by the removal race tests
 * (removal-races.test.ts, removal-named-locks.test.ts) and recorded here, not repeated.
 */
for (const schema of DIRECTORY_SCHEMAS) {
  describe(`coordinator rule in ${schema}`, () => {
    let db: pg.Client;
    before(async () => {
      db = await openDirectoryDatabase(schema);
    });
    after(async () => {
      await db.end();
    });

    beforeEach(async () => {
      await seedEventWorld(db, schema);
      // The group world gives each coordinator a parent grant on their own family; the rule says it is not needed.
      await db.query(
        "update app_role_grants set revoked_at = now() where subject_id = $1 and role = 'parent'",
        [ADMIN_G1],
      );
    });

    const call = caller(() => db, schema);
    /** The two group scope checks, as the signed-in coordinator, for one group. */
    const reach = (group: string, organization = ORGANIZATION) =>
      asActor(db, schema, authenticated(ADMIN_G1), async () => {
        const result = await db.query(
          "select has_core_scope($1, $2) as core, can_manage_group($2) as manage",
          [organization, group],
        );
        return [result.rows[0].core, result.rows[0].manage] as [boolean | null, boolean | null];
      });
    const canManageEvent = async () => {
      const page = await call(ADMIN_G1, "event_get($1)", [GROUP_EVENT]);
      return page.state === "success"
        ? (page.caller as { can_manage: boolean }).can_manage
        : page.code;
    };

    it("allowed: linked to an active parent in an active family, with no parent grant, the coordinator reaches their group (BR1.1)", async () => {
      const grants = await db.query(
        "select role from app_role_grants where subject_id = $1 and revoked_at is null order by role",
        [ADMIN_G1],
      );
      assert.deepEqual(
        grants.rows.map((row) => row.role),
        ["group_admin"],
        "the only live grant is the coordinator grant",
      );
      assert.deepEqual(await reach(GROUP_1), [true, true]);
      assert.equal(await canManageEvent(), true);
    });

    it("out of reach: another group of the community, and a group of another community, are not reached", async () => {
      assert.deepEqual(await reach(GROUP_2), [false, false]);
      const other = await reach(GROUP_OTHER, OTHER_ORGANIZATION);
      assert.deepEqual(other, [false, false]);
    });

    for (const [label, change, id] of [
      [
        "the linked parent is archived",
        "update parents set status = 'archived' where id = $1",
        PARENT_ROW_ADMIN_G1,
      ],
      [
        "the family is archived",
        "update families set status = 'archived', archived_at = now() where id = $1",
        FAMILY_ADMIN_G1,
      ],
      [
        "no parent is linked",
        "update parents set account_id = null where id = $1",
        PARENT_ROW_ADMIN_G1,
      ],
    ] as const) {
      it(`refused: when ${label}, the grant gives no reach (BR1.2)`, async () => {
        assert.deepEqual(await reach(GROUP_1), [true, true]);
        await db.query(change, [id]);
        assert.deepEqual(await reach(GROUP_1), [false, false]);
        assert.notEqual(await canManageEvent(), true);
      });
    }

    it("outdated screen: the grant revoked after the screen loaded, the next request is refused", async () => {
      assert.equal(await canManageEvent(), true);
      await db.query(
        "update app_role_grants set revoked_at = now() where subject_id = $1 and role = 'group_admin'",
        [ADMIN_G1],
      );
      assert.deepEqual(await reach(GROUP_1), [false, false]);
      assert.notEqual(await canManageEvent(), true);
    });

    it("repeated click: the checks are read-only and give the same answer twice", async () => {
      assert.deepEqual(await reach(GROUP_1), await reach(GROUP_1));
      assert.deepEqual(await reach(GROUP_2), await reach(GROUP_2));
      await db.query("update parents set status = 'archived' where id = $1", [PARENT_ROW_ADMIN_G1]);
      assert.deepEqual(await reach(GROUP_1), await reach(GROUP_1));
    });
  });
}
