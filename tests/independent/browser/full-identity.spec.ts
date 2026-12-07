import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { actor, messages, signIn, submit } from "../support/pilot-target.ts";
import {
  acceptInvitation,
  familyFixture,
  groups,
  marker,
  one,
  sendInvitation,
} from "../support/pilot-fixtures.ts";
import { accepted, command, lookupMailbox, rpc, test, version } from "../support/full-target.ts";

test("FULL-A01 FULL-E02 four independent sessions route correctly and signed-out tabs lose access", async ({
  qa,
}, info) => {
  for (const [label, route, heading] of [
    ["parent-1", "/szulo/szulok", "Szülők"],
    ["group-admin-1", "/admin/munkacsoportok", "Munkacsoportok"],
    ["teacher-1", "/teacher/szulok", "Szülők"],
    ["super-admin", "/admin/munkacsoportok", "Munkacsoportok"],
  ] as const) {
    const user = await qa.as(label);
    await user.goto(route);
    await expect(user.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    const result = await new AxeBuilder({ page: user }).analyze();
    await info.attach(label, {
      contentType: "application/json",
      body: Buffer.from(
        JSON.stringify(
          result.violations
            .filter((v) => v.impact === "serious" || v.impact === "critical")
            .map((v) => ({ id: v.id, impact: v.impact, count: v.nodes.length })),
        ),
      ),
    });
    expect
      .soft(
        result.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => v.id),
      )
      .toEqual([]);
    const skip = user.getByTestId("app-shell-skip-link");
    await user.bringToFront();
    // Some views focus their heading on entry. Try forward from the document, then go back through the header.
    await user.keyboard.press("Tab");
    for (let step = 0; step < 48; step++) {
      if (await skip.evaluate((node) => node === document.activeElement)) break;
      await user.keyboard.press("Shift+Tab");
    }
    await expect.soft(skip, `Keyboard path to main content for ${label}`).toBeFocused();
    if (await skip.evaluate((node) => node === document.activeElement)) {
      await user.keyboard.press("Enter");
      await expect(user).toHaveURL(/#fo-tartalom$/);
    }
    await user.setViewportSize({ width: 390, height: 844 });
    expect
      .soft(await user.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);
    if (label === "parent-1") {
      const separate = await qa.as("parent-2");
      await user.getByTestId("sign-out-button").first().click();
      await expect(user.getByTestId("sign-in-email")).toBeVisible();
      await user.goBack().catch(() => null);
      await user.goto(route);
      await expect(user.getByRole("heading", { name: heading, level: 1 })).toHaveCount(0);
      await separate.goto(route);
      await expect(separate.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    }
  }
});

test("FULL-A02 password recovery is neutral and the QA mailbox link is single-use", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    visitor = await qa.as();
  const f = await familyFixture(qa.db),
    person = f.parents[0]!;
  await acceptInvitation(visitor, await sendInvitation(admin, f.family, person), person);
  const a = await qa.as(),
    b = await qa.as();
  const unknown = `qa-unknown-${randomBytes(8).toString("hex")}@example.test`;
  async function ask(page: Page, address: string) {
    await page.goto("/jelszo-visszaallitas");
    await page.getByTestId("request-reset-email").fill(address);
    await submit(page, "request-reset-submit");
    const result = page.getByTestId("request-reset-confirmation");
    await expect(result).toBeVisible();
    return result.innerText();
  }
  expect(await ask(a, unknown)).toBe(await ask(b, person.email));
  expect(await messages(unknown)).toHaveLength(0);
  const link = await lookupMailbox(
    person.email,
    /\/jelszo-visszaallitas\/uj\?token_hash=[A-Za-z0-9_-]+&type=recovery/,
  );
  const updated = { ...person, password: `Új-QA-${randomBytes(7).toString("hex")}-7` };
  await b.goto(link);
  await b.getByTestId("set-password-input").fill(updated.password);
  await submit(b, "set-password-submit");
  await expect.poll(() => !new URL(b.url()).pathname.includes("jelszo-visszaallitas")).toBe(true);
  await a.goto(link);
  await a.getByTestId("set-password-input").fill(updated.password);
  await submit(a, "set-password-submit");
  await expect(a.getByTestId("set-password-error")).toBeVisible();
  await signIn(a, person);
  await expect(a.getByTestId("sign-in-email")).toBeVisible();
  const working = await qa.as(updated);
  await working.goto("/szulo/fiokom");
  await expect(working.getByTestId("account-page")).toBeVisible();
});

test("FULL-A03 own password and confirmed mail changes update only the intended actor", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    user = await qa.as();
  const f = await familyFixture(qa.db),
    initial = f.parents[0]!;
  await acceptInvitation(user, await sendInvitation(admin, f.family, initial), initial);
  const next = { ...initial, password: `Új-QA-${randomBytes(7).toString("hex")}-8` };
  await user.goto("/szulo/fiokom");
  const password = user.getByTestId("account-password-form");
  await password.getByLabel("Jelenlegi jelszó").fill(initial.password);
  await password.getByLabel("Új jelszó", { exact: true }).fill(next.password);
  await password.getByLabel("Új jelszó még egyszer").fill(next.password);
  await password.getByRole("button", { name: "Jelszó módosítása" }).click();
  await expect(user.getByTestId("account-password-form-state-success")).toBeVisible();
  const old = await qa.as();
  await signIn(old, initial);
  await expect(old.getByTestId("sign-in-email")).toBeVisible();
  const active = await qa.as(next);
  const newAddress = `qa-change-${randomBytes(8).toString("hex")}@example.test`;
  await active.goto("/szulo/fiokom");
  const email = active.getByTestId("account-email-form");
  await email.getByLabel("Új e-mail-cím").fill(newAddress);
  await email.getByLabel("Jelenlegi jelszó").fill(next.password);
  await email.getByRole("button", { name: "Megerősítő levél küldése" }).click();
  await expect(active.getByTestId("account-email-form-state-success")).toBeVisible();
  const oldAccount = await one(
    qa.db,
    "select email from accounts where id=(select account_id from parents where id=$1)",
    [initial.id],
  );
  expect(oldAccount.email === initial.email).toBe(true);
  const link = await lookupMailbox(newAddress, /\/email-megerosites\/[A-Za-z0-9_-]{43}/);
  const confirmation = await qa.as();
  await confirmation.goto(link);
  await confirmation.getByTestId("email-confirm-form").getByRole("button").click();
  await expect(confirmation.getByTestId("email-confirm-success")).toBeVisible();
  const later = await qa.as({ ...next, email: newAddress });
  await later.goto("/szulo/fiokom");
  await expect(later.getByTestId("account-page")).toBeVisible();
  const match = await one(
    qa.db,
    "select email=$2 as linked from accounts where id=(select account_id from parents where id=$1)",
    [initial.id, newAddress],
  );
  expect(match.linked).toBe(true);
});

test("FULL-A05 ordinary settings and family-record access respect admin scope", async ({ qa }) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    coordinator = await qa.as("group-admin-1");
  const settings = accepted(await rpc(admin, "settings_get"));
  expect(Object.keys(settings).length).toBeGreaterThan(1);
  for (const role of [parent, coordinator]) {
    const result = await rpc(
      role,
      "settings_save",
      command({
        p_expected_version: settings.version,
        p_enabled: !settings.enabled,
        p_recipient_scope: settings.recipient_scope,
      }),
    );
    expect
      .soft(result.state, "reminder setting writes require the governing role")
      .not.toBe("success");
    await role.goto("/admin/nyilvantartasok");
    await expect(role.getByTestId("admin-record-list")).toHaveCount(0);
  }
  const account = await one(qa.db, "select id from accounts where email=$1", [
    actor("super-admin").email,
  ]);
  const grant = await one(
    qa.db,
    "select g.id,v.authorization_version as version from app_role_grants g " +
      "join app_authorization_versions v on v.subject_id=g.subject_id where g.subject_id=$1 and g.role='super_admin' and g.revoked_at is null",
    [account.id],
  );
  const response = await rpc(
    admin,
    "governance_revoke",
    command({ p_grant_id: grant.id, p_expected_version: grant.version }),
  );
  expect(response.state).not.toBe("success");
  expect(
    (
      await one(qa.db, "select revoked_at is null as active from app_role_grants where id=$1", [
        grant.id,
      ])
    ).active,
  ).toBe(true);
});

test("FULL-A06 family creation creates one parent and child cluster with duplicate-address protection", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    coordinator = await qa.as("group-admin-1");
  const name = marker(),
    email = `qa-record-${randomBytes(8).toString("hex")}@example.test`;
  const payload = {
    display_name: name,
    parents: [{ display_name: `${name} Szülő`, email }],
    children: [{ display_name: `${name} Gyerek` }],
  };
  const created = accepted(await rpc(admin, "family_add", command({ p_family: payload })));
  const family = await one(qa.db, "select id from families where display_name=$1", [name]);
  expect(String(created.reference)).toBe(family.id);
  const counts = await one(
    qa.db,
    "select (select count(*)::int from parents where family_id=$1) p," +
      "(select count(*)::int from children where family_id=$1) c",
    [family.id],
  );
  expect(counts).toEqual({ p: 1, c: 1 });
  await admin.goto(`/admin/nyilvantartasok/${family.id}`);
  await expect(admin.getByText(name, { exact: true })).toBeVisible();
  const duplicate = { ...payload, display_name: marker() };
  expect((await rpc(admin, "family_add", command({ p_family: duplicate }))).state).not.toBe(
    "success",
  );
  expect((await rpc(coordinator, "family_add", command({ p_family: duplicate }))).state).toBe(
    "denied",
  );
  expect(
    (
      await one(qa.db, "select count(*)::int as n from families where display_name=$1", [
        duplicate.display_name,
      ])
    ).n,
  ).toBe(0);
});

test("W1-01 W1-02 FULL-A07 checked consent limits fields and both parents gate the child projection", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    a = await qa.as(),
    b = await qa.as();
  const other = await qa.as("parent-2"),
    teacher = await qa.as("teacher-1");
  const f = await familyFixture(qa.db, 2),
    [aa, bb] = f.parents;
  await acceptInvitation(a, await sendInvitation(admin, f.family, aa!), aa!);
  await acceptInvitation(b, await sendInvitation(admin, f.family, bb!), bb!);
  const versionOf = async (id: string) =>
    (await one(qa.db, "select version from parent_profiles where parent_id=$1", [id])).version;
  const note = marker();
  accepted(
    await rpc(
      a,
      "profile_update_own",
      command({
        p_parent_id: aa!.id,
        p_expected_version: await versionOf(aa!.id),
        p_fields: { hobby: note, phone: "+36 30 111 2222" },
      }),
    ),
  );
  const directory = async (p: Page) => {
    const payload = accepted(await rpc(p, "directory_list"));
    return (
      payload.items as {
        family_id: string;
        children?: unknown;
        parents: { id: string; hobby?: string; email?: string; phone?: string }[];
      }[]
    ).find((x) => x.family_id === f.family)!;
  };
  const shared = async (p: Page, id: string, on: boolean) =>
    accepted(
      await rpc(
        p,
        "profile_set_sharing",
        command({ p_parent_id: id, p_expected_version: await versionOf(id), p_sharing: on }),
      ),
    );
  for (const caller of [b, other, teacher]) {
    const card = await directory(caller),
      subject = card.parents.find((parent) => parent.id === aa!.id)!;
    expect(subject.hobby).toBeUndefined();
    expect(typeof subject.email).toBe(caller === teacher ? "string" : "undefined");
    if (caller !== b) expect(card.children).toBeUndefined();
  }
  await shared(a, aa!.id, true);
  expect((await directory(other)).parents.find((parent) => parent.id === aa!.id)?.hobby).toBe(note);
  expect((await directory(teacher)).children).toBeUndefined();
  await shared(b, bb!.id, true);
  for (const caller of [other, teacher]) expect((await directory(caller)).children).toBeDefined();
  await shared(a, aa!.id, false);
  expect((await directory(other)).children).toBeUndefined();
  expect((await directory(a)).parents.find((parent) => parent.id === aa!.id)?.hobby).toBe(note);
  await other.goto("/szulo/szulok");
  await other.getByTestId("directory-search-input").fill(f.name);
  await expect(other.getByText(f.name, { exact: true })).toBeVisible();
  expect(
    (
      await rpc(
        other,
        "profile_set_sharing",
        command({
          p_parent_id: aa!.id,
          p_expected_version: await versionOf(aa!.id),
          p_sharing: true,
        }),
      )
    ).state,
  ).toBe("denied");
});

test("FULL-A08 leaving one working group keeps the other group and ends coordinator reach", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    a = await qa.as();
  const f = await familyFixture(qa.db),
    p = f.parents[0]!;
  await acceptInvitation(a, await sendInvitation(admin, f.family, p), p);
  const [first, second] = await groups(qa.db);
  for (const group of [first!, second!])
    accepted(await rpc(a, "working_group_join", command({ p_group_id: group.id })));
  const membership = await one(
    qa.db,
    "select id,version from group_memberships where group_id=$1 and parent_id=$2 and status='active'",
    [first!.id, p.id],
  );
  accepted(
    await rpc(
      admin,
      "coordinator_appoint",
      command({ p_membership_id: membership.id, p_expected_version: membership.version }),
    ),
  );
  await a.goto(`/szulo/munkacsoportok/${first!.id}`);
  await expect(a.getByRole("button", { name: "Kilépek", exact: true })).toBeVisible();
  accepted(
    await rpc(
      a,
      "working_group_leave",
      command({
        p_membership_id: membership.id,
        p_expected_version: await version(qa.db, "group_memberships", membership.id),
      }),
    ),
  );
  const active = await one(
    qa.db,
    "select count(*)::int as n from group_memberships where parent_id=$1 and status='active'",
    [p.id],
  );
  expect(active.n).toBe(1);
  const grants = await one(
    qa.db,
    "select count(*)::int as n from app_role_grants g join parents p on p.account_id=g.subject_id " +
      "where p.id=$1 and g.scope_id=$2 and g.role='group_admin' and g.revoked_at is null",
    [p.id, first!.id],
  );
  expect(grants.n).toBe(0);
});
