import { randomBytes } from "node:crypto";
import { expect } from "@playwright/test";
import { accepted, command, lookupMailbox, rpc, test, version } from "../support/full-target.ts";
import {
  acceptInvitation,
  familyFixture,
  marker,
  one,
  removeFamily,
  sendInvitation,
} from "../support/pilot-fixtures.ts";
import { messages, signIn, submit } from "../support/pilot-target.ts";

const address = (name: string) => `iqa-${name}-${randomBytes(8).toString("hex")}@example.test`;
const emailLink = /\/email-megerosites\/[A-Za-z0-9_-]{43}/;
const resetLink = /\/jelszo-visszaallitas\/uj\?token_hash=[A-Za-z0-9_-]+&type=recovery/;

test("COMP-ID-LOCK five wrong passwords block the valid password, then the ordinary window releases the account", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    onboarding = await qa.as(),
    fresh = await qa.as();
  const f = await familyFixture(qa.db),
    person = f.parents[0]!;
  await acceptInvitation(onboarding, await sendInvitation(admin, f.family, person), person);
  // A unique synthetic address has no pre-existing attempts. Capture only hashes created after this test starts.
  const instant = (await one(qa.db, "select now() as ts")).ts;
  for (let n = 0; n < 5; n++) {
    await signIn(fresh, { ...person, password: `Invalid-test-password-${n}` });
    await expect(fresh.getByTestId("sign-in-error")).toBeVisible();
  }
  await signIn(fresh, person);
  const locked = await fresh.getByTestId("sign-in-error").innerText();
  expect(locked).toMatch(/próbálkozz.*később|túl sok|ideiglenes/i);
  const attempt = await one(
    qa.db,
    "select email_hash,count(*)::int as attempts from sign_in_attempts where attempted_at>=$1 group by email_hash",
    [instant],
  );
  expect(attempt.attempts).toBe(5);
  await qa.db.query(
    "update sign_in_attempts set attempted_at=now()-interval '16 minutes' where email_hash=$1 and attempted_at>=$2",
    [attempt.email_hash, instant],
  );
  expect(
    (await one(qa.db, "select identity_sign_in_locked($1) as blocked", [attempt.email_hash]))
      .blocked,
  ).toBe(false);
  const auth = await one(
    qa.db,
    "select encode(sha256(convert_to('hook:'||id::text,'UTF8')),'hex') as digest from auth.users where email=$1",
    [person.email],
  );
  const hookAttempts = await one(
    qa.db,
    "select count(*)::int as n from public.sign_in_attempts where email_hash=$1 and attempted_at>=$2",
    [auth.digest, instant],
  );
  expect(hookAttempts.n).toBe(5);
  await qa.db.query(
    "update public.sign_in_attempts set attempted_at=now()-interval '16 minutes' where email_hash=$1 and attempted_at>=$2",
    [auth.digest, instant],
  );
  const reopened = await qa.as(person);
  await reopened.goto("/szulo/fiokom");
  await expect(reopened.getByTestId("account-page")).toBeVisible();
});

test("COMP-ID-RESET expired recovery is refused while the old credential still works", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    member = await qa.as(),
    visitor = await qa.as();
  const f = await familyFixture(qa.db),
    person = f.parents[0]!;
  await acceptInvitation(member, await sendInvitation(admin, f.family, person), person);
  await visitor.goto("/jelszo-visszaallitas");
  await visitor.getByTestId("request-reset-email").fill(person.email);
  await submit(visitor, "request-reset-submit");
  const link = await lookupMailbox(person.email, resetLink);
  const result = await qa.db.query(
    "update auth.users set recovery_sent_at=now()-interval '2 hours' where email=$1 and recovery_sent_at is not null",
    [person.email],
  );
  expect(result.rowCount).toBe(1);
  await visitor.goto(link);
  await visitor.getByTestId("set-password-input").fill("Új-QA-lejárt-79");
  await submit(visitor, "set-password-submit");
  await expect(visitor.getByTestId("set-password-error")).toBeVisible();
  await signIn(visitor, person);
  await visitor.goto("/szulo/fiokom");
  await expect(visitor.getByTestId("account-page")).toBeVisible();
});

test("COMP-ID-MAIL cancelling a pending email change voids its link, collisions are refused, the old address receives the confirmation notice", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as(),
    visitor = await qa.as();
  const f = await familyFixture(qa.db, 2),
    person = f.parents[0]!,
    other = f.parents[1]!;
  await acceptInvitation(parent, await sendInvitation(admin, f.family, person), person);
  const otherSession = await qa.as();
  await acceptInvitation(otherSession, await sendInvitation(admin, f.family, other), other);
  const compose = async (target: string) => {
    await parent.goto("/szulo/fiokom");
    const form = parent.getByTestId("account-email-form");
    await form.getByLabel("Új e-mail-cím").fill(target);
    await form.getByLabel("Jelenlegi jelszó").fill(person.password);
    await form.getByRole("button", { name: "Megerősítő levél küldése" }).click();
  };
  const cancelAddress = address("cancel"),
    next = address("change");
  await compose(cancelAddress);
  await expect(parent.getByTestId("account-email-form-state-success")).toBeVisible();
  const cancelled = await lookupMailbox(cancelAddress, emailLink);
  await parent.reload();
  await parent.getByTestId("account-email-pending").getByRole("button", { name: "Mégse" }).click();
  await expect(parent.getByTestId("account-email-pending")).toHaveCount(0);
  await visitor.goto(cancelled);
  const confirm = visitor.getByTestId("email-confirm-form").getByRole("button");
  if (await confirm.isVisible()) await confirm.click();
  await expect(visitor.getByTestId("email-confirm-not-valid")).toBeVisible();
  await compose(other.email);
  await expect(parent.getByTestId("account-email-form-state-success")).toHaveCount(0);
  expect((await messages(other.email)).filter((m) => emailLink.test(m.Text ?? ""))).toHaveLength(0);
  const before = (await messages(person.email)).length;
  await compose(next);
  await expect(parent.getByTestId("account-email-form-state-success")).toBeVisible();
  await visitor.goto(await lookupMailbox(next, emailLink));
  await visitor.getByTestId("email-confirm-form").getByRole("button").click();
  await expect(visitor.getByTestId("email-confirm-success")).toBeVisible();
  await expect.poll(async () => (await messages(person.email)).length).toBe(before + 1);
  const linked = await one(
    qa.db,
    "select count(*)::int as n from accounts where id=(select account_id from parents where id=$1) and email=$2",
    [person.id, next],
  );
  expect(linked.n).toBe(1);
});

test("COMP-ID-ACTIVE account deactivation revokes online access and reactivation requires a fresh session", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as(),
    visitor = await qa.as();
  const f = await familyFixture(qa.db),
    person = f.parents[0]!;
  await acceptInvitation(parent, await sendInvitation(admin, f.family, person), person);
  const account = await one(qa.db, "select account_id from parents where id=$1", [person.id]);
  const payload = { p_account_id: account.account_id };
  accepted(await rpc(admin, "account_deactivate", command(payload)));
  await parent.goto("/szulo/fiokom");
  await expect(parent.getByTestId("account-page")).toHaveCount(0);
  await signIn(visitor, person);
  await expect(visitor.getByTestId("sign-in-error")).toBeVisible();
  accepted(await rpc(admin, "account_reactivate", command(payload)));
  await signIn(visitor, person);
  await visitor.goto("/szulo/fiokom");
  await expect(visitor.getByTestId("account-page")).toBeVisible();
});

test("COMP-ID-SETTINGS an administrator saves a new setting and a stale write cannot replace it", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const initial = accepted(await rpc(admin, "settings_get"));
  const previous = {
    p_expected_version: initial.version,
    p_enabled: initial.enabled,
    p_recipient_scope: initial.recipient_scope,
  };
  const updated = {
    ...previous,
    p_recipient_scope: initial.recipient_scope === "group" ? "duty" : "group",
  };
  try {
    expect((await rpc(parent, "settings_save", command(updated))).state).not.toBe("success");
    accepted(await rpc(admin, "settings_save", command(updated)));
    expect(accepted(await rpc(admin, "settings_get")).recipient_scope).toBe(
      updated.p_recipient_scope,
    );
    expect((await rpc(admin, "settings_save", command(previous))).state).not.toBe("success");
    expect(accepted(await rpc(admin, "settings_get")).recipient_scope).toBe(
      updated.p_recipient_scope,
    );
  } finally {
    const current = accepted(await rpc(admin, "settings_get"));
    if (current.recipient_scope !== previous.p_recipient_scope)
      accepted(
        await rpc(
          admin,
          "settings_save",
          command({ ...previous, p_expected_version: current.version }),
        ),
      );
  }
});

test("COMP-DIR-EDIT standalone removal refuses the only parent; editing a different family retains relationship and rejects stale storage", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin");
  const only = await familyFixture(qa.db),
    second = await familyFixture(qa.db, 2);
  const uid = only.parents[0]!.id;
  expect(
    (
      await rpc(
        admin,
        "parent_remove",
        command({ p_parent_id: uid, p_expected_version: await version(qa.db, "parents", uid) }),
      )
    ).state,
  ).not.toBe("success");
  expect((await one(qa.db, "select status from parents where id=$1", [uid])).status).toBe("active");
  const edited = second.parents[0]!,
    v = await version(qa.db, "parents", edited.id);
  const next = marker();
  accepted(
    await rpc(
      admin,
      "parent_edit",
      command({ p_parent_id: edited.id, p_expected_version: v, p_fields: { display_name: next } }),
    ),
  );
  const reply = await rpc(
    admin,
    "parent_edit",
    command({
      p_parent_id: edited.id,
      p_expected_version: v,
      p_fields: { display_name: marker() },
    }),
  );
  expect(reply.state).not.toBe("success");
  expect(
    await one(qa.db, "select display_name,family_id from parents where id=$1", [edited.id]),
  ).toEqual({ display_name: next, family_id: second.family });
});

for (const mode of ["parent", "anonymise", "delete"] as const) {
  test(`COMP-LIFE-AUTH ${mode} commits with real QA Auth rejection and the admin retry later erases the address`, async ({
    qa,
  }) => {
    const admin = await qa.as("super-admin"),
      parent = await qa.as();
    const f = await familyFixture(qa.db, 2),
      person = f.parents[0]!;
    await acceptInvitation(parent, await sendInvitation(admin, f.family, person), person);
    const auth = await one(qa.db, "select id from auth.users where email=$1", [person.email]);
    const id = String(auth.id);
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Missing QA-only Auth erasure subject");
    if (mode !== "parent") {
      if (mode === "anonymise") {
        const { dutyFixture } = await import("../support/pilot-fixtures.ts");
        await dutyFixture(qa.db, { minutes: -3000, family: f.family });
      }
      await removeFamily(admin, f.family);
      await qa.db.query("update families set archived_at=now()-interval '32 days' where id=$1", [
        f.family,
      ]);
    }
    const guard = `qa_erasure_${randomBytes(8).toString("hex")}`;
    // This trigger applies only to deletion of the new fictitious QA Auth identity.
    await qa.db.query(`create function worker_1.${guard}() returns trigger language plpgsql
      as $$ begin raise exception 'isolated QA erasure refusal'; end; $$`);
    try {
      await qa.db.query(`create trigger ${guard} before delete on auth.users for each row
        when (OLD.id = '${id}'::uuid) execute function worker_1.${guard}()`);
      if (mode === "parent") {
        await admin.goto(`/admin/nyilvantartasok/${f.family}/szulo/${person.id}/eltavolitas`);
        await submit(admin, "admin-parent-remove-form-submit-button");
        await expect(admin.getByTestId("admin-removal-success")).toBeVisible();
        await expect(admin.getByTestId("admin-removal-erasure-warning")).toBeVisible();
      } else {
        await admin.goto("/admin/adatvedelem");
        await admin.getByTestId(`admin-lifecycle-confirm-${f.family}`).check();
        await submit(admin, `admin-lifecycle-run-${f.family}-submit-button`);
      }
      const result = await one(
        qa.db,
        "select attempts,last_failure,reason from sign_in_erasures where account_id=$1",
        [id],
      );
      expect(result.attempts).toBeGreaterThanOrEqual(1);
      expect(["rejected", "unavailable"]).toContain(result.last_failure);
      expect(result.reason).toBe(
        mode === "parent"
          ? "parent_removed"
          : mode === "anonymise"
            ? "family_anonymised"
            : "family_deleted",
      );
      const state = await one(
        qa.db,
        `select (select count(*)::int from auth.users where email=$1) as in_auth,
        (select count(*)::int from accounts where email=$1) as in_app`,
        [person.email],
      );
      expect(state).toEqual({ in_auth: 1, in_app: 0 });
      await parent.goto("/szulo/fiokom");
      await expect(parent.getByTestId("account-page")).toHaveCount(0);
    } finally {
      await qa.db.query(`drop trigger if exists ${guard} on auth.users`);
      await qa.db.query(`drop function if exists worker_1.${guard}()`);
    }
    const pending = await one(qa.db, "select id from sign_in_erasures where account_id=$1", [id]);
    await admin.goto("/admin/adatvedelem");
    const card = admin.getByTestId(`admin-erasure-${pending.id}`);
    await expect(card).toBeVisible();
    expect((await card.innerText()).includes(person.email)).toBe(false);
    await submit(admin, `admin-erasure-retry-${pending.id}-submit-button`);
    await expect(card).toHaveCount(0);
    expect(
      await one(
        qa.db,
        `select (select count(*)::int from auth.users where email=$1) as in_auth,
      (select count(*)::int from sign_in_erasures where account_id=$2) as pending`,
        [person.email, id],
      ),
    ).toEqual({ in_auth: 0, pending: 0 });
  });
}

test("COMP-ID-REFRESH a normal refresh restores access, but an Auth session idle longer than 30 days cannot refresh", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as();
  const f = await familyFixture(qa.db),
    person = f.parents[0]!;
  await acceptInvitation(parent, await sendInvitation(admin, f.family, person), person);
  await parent.goto("/szulo/fiokom");
  await expect(parent.getByTestId("account-page")).toBeVisible();
  const auth = await one(qa.db, "select id from auth.users where email=$1", [person.email]);
  const context = parent.context();
  await context.clearCookies({ name: "wb_access" });
  await parent.goto("/szulo/fiokom");
  await expect(parent.getByTestId("account-page")).toBeVisible();
  expect((await context.cookies()).some((cookie) => cookie.name === "wb_access")).toBe(true);
  const old = await qa.db.query(
    `update auth.sessions set created_at=now()-interval '31 days',
    updated_at=now()-interval '31 days',refreshed_at=now()-interval '31 days' where user_id=$1`,
    [auth.id],
  );
  expect(old.rowCount).toBe(1);
  await context.clearCookies({ name: "wb_access" });
  await parent.goto("/szulo/fiokom");
  await expect(parent.getByTestId("account-page")).toHaveCount(0);
  await expect(parent.getByRole("link", { name: /bejelentkezés/i }).first()).toBeVisible();
});
