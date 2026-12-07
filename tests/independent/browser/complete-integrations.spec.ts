import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect } from "@playwright/test";
import { APP, CONFIG, assertRunningStack, qaEnvironment } from "../../../scripts/qa/cli.ts";
import { lookupMailbox, test } from "../support/full-target.ts";
import { acceptInvitation, familyFixture, one, sendInvitation } from "../support/pilot-fixtures.ts";
import { actor, messages, submit } from "../support/pilot-target.ts";

const application = (path: string) => pathToFileURL(join(APP, path)).href;

test("COMP-SMTP failed invitation is stored once, replay is safe and an admin resend reaches the local recipient", async ({
  qa,
}) => {
  const adminPage = await qa.as("super-admin"),
    parent = await qa.as();
  assertRunningStack();
  const environment = qaEnvironment();
  const configModule = (await import(
    application("src/runtime/database/config.ts")
  )) as typeof import("../../../src/runtime/database/config.ts");
  const { createDatabaseClient } = (await import(
    application("src/runtime/database/client.ts")
  )) as typeof import("../../../src/runtime/database/client.ts");
  const { createAdminAccess } = (await import(
    application("src/identity/admin-client.ts")
  )) as typeof import("../../../src/identity/admin-client.ts");
  const { createSignInService } = (await import(
    application("src/identity/service.ts")
  )) as typeof import("../../../src/identity/service.ts");
  const { createEventEmitter } = (await import(
    application("src/identity/events.ts")
  )) as typeof import("../../../src/identity/events.ts");
  const { createInvitationMailer, createAccountMailer } = (await import(
    application("src/identity/mail.ts")
  )) as typeof import("../../../src/identity/mail.ts");
  const { sendParentInvitation } = (await import(
    application("src/identity/account-changes.ts")
  )) as typeof import("../../../src/identity/account-changes.ts");
  const config = configModule.requireDatabaseConfig(environment);
  const local = configModule.requireIdentitySettings(environment, config.url);
  const token = (await adminPage.context().cookies("http://127.0.0.1:3200")).find(
    (cookie) => cookie.name === "wb_access",
  )?.value;
  if (!token || config.url !== "http://127.0.0.1:55321" || config.schema !== "worker_1")
    throw new Error("Missing isolated QA transport binding");
  const account = await one(qa.db, "select id from accounts where email=$1", [
    actor("super-admin").email,
  ]);
  const family = await familyFixture(qa.db),
    person = family.parents[0]!;
  let blocked = 0;
  const privateEvents: string[] = [];
  // Substitute only the invitation transport for this one synthetic address. Resend uses the normal running app.
  const refusingTransport = {
    send: async (message: { to: string }) => {
      if (message.to !== person.email) throw new Error("Unexpected QA recipient");
      blocked += 1;
      throw new Error("Independent QA SMTP refusal");
    },
  };
  const deps = {
    service: createSignInService({ url: config.url, publicKey: config.publicKey }),
    admin: createAdminAccess({
      url: config.url,
      serviceKey: environment.SUPABASE_SERVICE_ROLE_KEY!,
      schema: config.schema,
    }),
    database: createDatabaseClient(config),
    mailer: createAccountMailer({ transport: refusingTransport, from: local.smtp.from }),
    invitationMailer: createInvitationMailer({
      transport: refusingTransport,
      from: local.smtp.from,
    }),
    events: createEventEmitter({
      secret: config.sessionSecret,
      sink: (line) => privateEvents.push(line),
    }),
    emailKeySecret: config.sessionSecret,
    appPublicUrl: local.appPublicUrl,
  };
  const caller = { accessToken: token, accountId: account.id };
  const input = { parentId: person.id, email: person.email, idempotencyKey: randomUUID() };
  const first = await sendParentInvitation(caller, input, deps);
  expect(first).toMatchObject({
    state: "dependency-failure-retryable",
    code: "INVITATION_MAIL_NOT_SENT",
  });
  const old = await one(qa.db, "select id,status from invitations where target_id=$1", [person.id]);
  expect(old.status).toBe("pending");
  const replay = await sendParentInvitation(caller, input, deps);
  expect(replay).toMatchObject({ state: "success", data: { invitationId: old.id, mailed: false } });
  expect(blocked).toBe(1);
  expect(privateEvents.join("\n")).not.toContain(person.email);
  expect(await messages(person.email)).toHaveLength(0);
  await sendInvitation(adminPage, family.family, person);
  const link = await lookupMailbox(person.email, /\/meghivas\/[A-Za-z0-9_-]{43}/);
  const rows = (
    await qa.db.query(
      "select status,count(*)::int as n from invitations where target_id=$1 group by status",
      [person.id],
    )
  ).rows;
  expect(rows).toEqual(expect.arrayContaining([{ status: "pending", n: 1 }]));
  await acceptInvitation(parent, link, person);
  expect(
    (await one(qa.db, "select count(*)::int as n from auth.users where email=$1", [person.email]))
      .n,
  ).toBe(1);
});

test("COMP-SCHED registered daily and Friday checks each finish successfully on the pinned database", async ({
  qa,
}, info) => {
  assertRunningStack();
  const env = qaEnvironment();
  const { main, defaultTimedRunDeps } = (await import(
    application("scripts/timed-run.ts")
  )) as typeof import("../../../scripts/timed-run.ts");
  const now = (await one(qa.db, "select now() as ts")).ts;
  const base = defaultTimedRunDeps();
  const logs: string[] = [];
  for (const kind of ["daily", "friday_noon"] as const) {
    const status = await main(["--mode", kind, "--schema", "worker_1"], {
      ...base,
      environment: env,
      readFile: () => undefined,
      log(line) {
        logs.push(line);
      },
    });
    expect(status, kind).toBe(0);
  }
  const checks = await qa.db.query(
    `select check_name,run_kind,outcome from timed_check_runs where started_at>=$1
    order by run_kind,check_name`,
    [now],
  );
  expect(checks.rows).toEqual([
    ...[
      "animal_empty_slots",
      "animal_fair_share",
      "checklist_unclaimed_alert",
      "duty_reminders",
      "event_lead_notice",
      "housekeeping",
      "library_return_due",
      "recurring_duties",
      "rota_week_reminder",
      "swap_expiry",
      "todo_deadline_reminder",
      "weekend_picks_reminder",
    ].map((check_name) => ({ check_name, run_kind: "daily", outcome: "success" })),
    { check_name: "weekend_picks_alert", run_kind: "friday_noon", outcome: "success" },
  ]);
  await info.attach("check-outcomes", {
    body: JSON.stringify(checks.rows),
    contentType: "application/json",
  });
});

test("COMP-SMTP-UI the live invitation form reports local SMTP unavailability and a fresh retry sends one mail", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as();
  const family = await familyFixture(qa.db),
    person = family.parents[0]!;
  const target = `supabase_inbucket_${CONFIG.projectId}`;
  if (!assertRunningStack().includes(target)) throw new Error("Missing the owned QA mail catcher");
  const docker = (...args: string[]) =>
    execFileSync("docker", args, { encoding: "utf8", timeout: 3500 }).trim();
  if (docker("inspect", "--format", "{{.State.Paused}}", target) !== "false")
    throw new Error("QA mail catcher was already paused");
  const id = `admin-parent-invite-${person.id}`;
  await admin.goto(`/admin/nyilvantartasok/${family.family}`);
  await expect(admin.getByTestId(`${id}-submit-button`)).toBeVisible();
  docker("pause", target);
  try {
    await submit(admin, `${id}-submit-button`);
    await expect(admin.getByTestId(`${id}-state-retryable`)).toBeVisible();
    await expect(admin.getByTestId(`${id}-state-success`)).toHaveCount(0);
    expect(
      await one(
        qa.db,
        "select count(*)::int as n from invitations where target_id=$1 and status='pending'",
        [person.id],
      ),
    ).toEqual({ n: 1 });
  } finally {
    docker("unpause", target);
  }
  expect(docker("inspect", "--format", "{{.State.Paused}}", target)).toBe("false");
  await expect.poll(async () => (await messages(person.email)).length).toBe(0);
  const link = await sendInvitation(admin, family.family, person);
  await acceptInvitation(parent, link, person);
  expect((await messages(person.email)).length).toBe(1);
});
