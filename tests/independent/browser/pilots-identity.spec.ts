import { expect, test } from "@playwright/test";
import { actor, messages, pilotDb, session, submit } from "../support/pilot-target.ts";
import {
  acceptInvitation,
  dutyFixture,
  familyFixture,
  groups,
  one,
  sendInvitation,
} from "../support/pilot-fixtures.ts";

test("IQA-01-01 admin sends one real invitation and the intended parent signs in", async ({
  browser,
}) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const visitor = await session(browser);
  try {
    const f = await familyFixture(db);
    const person = f.parents[0]!;
    const link = await sendInvitation(admin.page, f.family, person);
    await acceptInvitation(visitor.page, link, person);
    const linked = await one(
      db,
      "select p.family_id, p.account_id is not null as linked, " +
        "(select count(*)::int from auth.users u where u.id=p.account_id) as users, " +
        "(select count(*)::int from app_role_grants g where g.subject_id=p.account_id " +
        "and g.role='parent' and g.scope_id=p.family_id and g.revoked_at is null) as grants " +
        "from parents p where p.id=$1",
      [person.id],
    );
    expect(linked).toEqual({ family_id: f.family, linked: true, users: 1, grants: 1 });
    const fresh = await session(browser, person);
    try {
      await fresh.page.goto("/szulo/fiokom");
      await expect(fresh.page.getByRole("heading", { name: /fiókom/i })).toBeVisible();
      await fresh.page.goto(`/admin/nyilvantartasok/${f.family}`);
      await expect(fresh.page.getByTestId("admin-parents-panel")).toHaveCount(0);
    } finally {
      await fresh.context.close();
    }
  } finally {
    await Promise.all([db.end(), admin.context.close(), visitor.context.close()]);
  }
});

test("IQA-01-02 expired and spent links fail, and the admin reissues the expired invitation", async ({
  browser,
}) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const visitor = await session(browser);
  try {
    const f = await familyFixture(db);
    const person = f.parents[0]!;
    const first = await sendInvitation(admin.page, f.family, person);
    const ttl = await one(
      db,
      "select extract(epoch from (expires_at-created_at))::int as ttl " +
        "from invitations where target_id=$1",
      [person.id],
    );
    expect(ttl.ttl).toBe(7 * 24 * 60 * 60);
    await db.query(
      "update invitations set created_at=now()-interval '8 days', expires_at=now()-interval '1 day' " +
        "where target_id=$1 and status='pending'",
      [person.id],
    );
    await visitor.page.goto(first);
    await expect(visitor.page.getByTestId("real-invitation-not-valid")).toBeVisible();
    const reissued = await sendInvitation(admin.page, f.family, person, 1);
    expect(reissued === first).toBe(false);
    await acceptInvitation(visitor.page, reissued, person);
    const spent = await session(browser);
    try {
      for (const link of [first, reissued]) {
        await spent.page.goto(link);
        await expect(spent.page.getByTestId("real-invitation-not-valid")).toBeVisible();
        const body = await spent.page.locator("body").innerText();
        expect(body.includes(person.email) || body.includes(f.name)).toBe(false);
      }
    } finally {
      await spent.context.close();
    }
    const result = await one(
      db,
      "select count(*) filter (where status='accepted')::int as accepted from invitations " +
        "where target_id=$1",
      [person.id],
    );
    expect(result.accepted).toBe(1);
  } finally {
    await Promise.all([db.end(), admin.context.close(), visitor.context.close()]);
  }
});

test("IQA-01-03 two submitted acceptances create one identity and other roles cannot send", async ({
  browser,
}) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const a = await session(browser);
  const b = await session(browser);
  try {
    const f = await familyFixture(db);
    const person = f.parents[0]!;
    const record = `/admin/nyilvantartasok/${f.family}`;
    for (const label of ["parent-1", "teacher-1", "group-admin-1", "signed-out"]) {
      const probe = await session(browser, label === "signed-out" ? undefined : actor(label));
      try {
        await probe.page.goto(record);
        await expect(
          probe.page.getByTestId(`admin-parent-invite-${person.id}-submit-button`),
        ).toHaveCount(0);
      } finally {
        await probe.context.close();
      }
    }
    expect(await messages(person.email)).toHaveLength(0);
    const link = await sendInvitation(admin.page, f.family, person);
    await Promise.all(
      [a.page, b.page].map(async (page) => {
        await page.goto(link);
        await page.getByTestId("accept-invitation-password").fill(person.password);
      }),
    );
    await Promise.all([a.page, b.page].map((page) => submit(page, "accept-invitation-submit")));
    const counts = await one(
      db,
      "select (select count(*)::int from auth.users where email=$1) as users, " +
        "(select count(*)::int from parents where id=$2 and account_id is not null) as links, " +
        "(select count(*)::int from app_role_grants g join parents p on p.account_id=g.subject_id " +
        "where p.id=$2 and g.role='parent' and g.revoked_at is null) as grants",
      [person.email, person.id],
    );
    expect(counts).toEqual({ users: 1, links: 1, grants: 1 });
    const c = await session(browser);
    try {
      await c.page.goto(link);
      await expect(c.page.getByTestId("real-invitation-not-valid")).toBeVisible();
    } finally {
      await c.context.close();
    }
  } finally {
    await Promise.all([db.end(), admin.context.close(), a.context.close(), b.context.close()]);
  }
});

test("IQA-01-04 revoke one coordinator grant with a group action already open", async ({
  browser,
}) => {
  const db = await pilotDb();
  const admin = await session(browser, actor("super-admin"));
  const parent = await session(browser);
  try {
    const f = await familyFixture(db);
    const person = f.parents[0]!;
    await acceptInvitation(parent.page, await sendInvitation(admin.page, f.family, person), person);
    const [a, b] = await groups(db);
    const taskA = await dutyFixture(db, { group: a!.id });
    const taskB = await dutyFixture(db, { group: b!.id });
    for (const group of [a!, b!]) {
      await parent.page.goto(`/szulo/munkacsoportok/${group.id}`);
      await parent.page.getByRole("button", { name: "Csatlakozom", exact: true }).click();
      await expect(parent.page.getByRole("button", { name: "Kilépek", exact: true })).toBeVisible();
      await admin.page.goto(`/admin/munkacsoportok/${group.id}`);
      const member = admin.page
        .locator("li")
        .filter({ hasText: person.name })
        .filter({
          has: admin.page.getByRole("button", { name: "Koordinátorrá teszem", exact: true }),
        });
      await member.getByRole("button", { name: "Koordinátorrá teszem", exact: true }).click();
      await expect(admin.page.getByText("Koordinátor lett.", { exact: true })).toBeVisible();
    }
    const old = await session(browser, person);
    const observer = await session(browser, person);
    try {
      const path = (id: string) => `/admin/feladatok/${id}`;
      await old.page.goto(path(taskA.id));
      const edit = old.page.getByTestId("admin-task-edit-form-submit-button");
      await expect(edit).toBeVisible();
      await admin.page.goto(`/admin/munkacsoportok/${a!.id}`);
      const revoke = admin.page
        .locator("li")
        .filter({ hasText: person.name })
        .getByRole("button", { name: "Visszavonom a jogot", exact: true });
      await revoke.click();
      await expect(
        admin.page.getByText("A koordinátori jog visszavonva.", { exact: true }),
      ).toBeVisible();
      const before = await one(db, "select title,version from tasks where id=$1", [taskA.id]);
      await old.page.getByTestId("admin-task-title-input").fill("IQA tiltott módosítás");
      const revoked = await one(
        db,
        "select count(*)::int as n from audit_events where action='role.revoke' " +
          "and outcome='success' and group_id=$1 and target_id=(select account_id from parents where id=$2)",
        [a!.id, person.id],
      );
      expect(revoked.n).toBe(1);
      await submit(old.page, "admin-task-edit-form-submit-button");
      const after = await one(db, "select title,version from tasks where id=$1", [taskA.id]);
      expect(after).toEqual(before);
      await observer.page.goto(path(taskA.id));
      await expect(observer.page.getByTestId("admin-task-edit-form-submit-button")).toHaveCount(0);
      await expect(observer.page.getByRole("heading", { name: taskA.title })).toHaveCount(0);
      const fresh = await session(browser, person);
      try {
        await fresh.page.goto(path(taskB.id));
        await expect(fresh.page.getByTestId("admin-task-edit-form-submit-button")).toBeVisible();
        await fresh.page.goto("/szulo/fiokom");
        await expect(fresh.page.getByRole("heading", { name: /fiókom/i })).toBeVisible();
      } finally {
        await fresh.context.close();
      }
    } finally {
      await Promise.all([old.context.close(), observer.context.close()]);
    }
  } finally {
    await Promise.all([db.end(), admin.context.close(), parent.context.close()]);
  }
});
