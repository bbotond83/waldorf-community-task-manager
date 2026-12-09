import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { APP, assertRunningStack, qaEnvironment } from "../../../scripts/qa/cli.ts";
import { deliverUntilSent } from "../../../scripts/qa/deliver-until.ts";
import { actor, messages, pilotDb, session, submit } from "../support/pilot-target.ts";
import {
  decideCancellation,
  dutyFixture,
  familyFixture,
  member,
  one,
  places,
  requestCancellation,
  requestRow,
} from "../support/pilot-fixtures.ts";

const duty = (id: string) => `/szulo/feladatok/${id}`;
const signup = (page: Page) => submit(page, "signup-form-submit-button");
const reason = "IQA kitalált indok";

test("IQA-02-01 one family place and a single logical sign-up confirmation", async ({
  browser,
}) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  const duplicate = await session(browser, actor("parent-1"));
  try {
    const m = await member(db, "parent-1");
    const seed = (await import(
      pathToFileURL(join(APP, "scripts/db/seed/data.ts")).href
    )) as typeof import("../../../scripts/db/seed/data.ts");
    const secondAccount = await one(
      db,
      "select account_id from parents where family_id=$1 " +
        "and account_id<>$2 and status='active'",
      [m.family_id, m.account_id],
    );
    const secondParent = seed
      .seedAccounts("worker_1")
      .find((user) => user.id === secondAccount.account_id);
    if (!secondParent) throw new Error("Second active fixture parent unavailable");
    const sibling = await session(browser, secondParent);
    const c = await familyFixture(db);
    const task = await dutyFixture(db, { capacity: 3, family: c.family });
    await a.page.goto(duty(task.id));
    await duplicate.page.goto(duty(task.id));
    await signup(a.page);
    await expect(a.page.getByTestId("signup-form-state-success")).toBeVisible();
    await signup(duplicate.page);
    await duplicate.page.reload();
    await expect(duplicate.page.getByTestId("signup-form-submit-button")).toHaveCount(0);
    expect((await places(db, task.id)).map((p) => p.family_id).sort()).toEqual(
      [m.family_id, c.family].sort(),
    );
    await a.page.goto("/szulo/feladataim");
    await expect(a.page.getByText(task.title, { exact: true })).toBeVisible();
    try {
      await sibling.page.goto(duty(task.id));
      await expect(sibling.page.getByTestId("duty-detail-state")).toContainText("Vállalt");
      await expect(sibling.page.getByTestId("signup-form-submit-button")).toHaveCount(0);
    } finally {
      await sibling.context.close();
    }
    const counts = await one(
      db,
      "select count(*)::int as n from notifications where task_id=$1 " +
        "and parent_id=$2 and kind='sign_up_confirmed'",
      [task.id, m.id],
    );
    expect(counts.n).toBe(1);
  } finally {
    await Promise.all([db.end(), a.context.close(), duplicate.context.close()]);
  }
});

test("IQA-02-02 deterministic overlap for last place in both orders", async ({ browser }, info) => {
  const obs = await pilotDb(undefined, true);
  try {
    for (const order of [
      ["parent-1", "parent-2"],
      ["parent-2", "parent-1"],
    ]) {
      const first = await session(browser, actor(order[0]!));
      const second = await session(browser, actor(order[1]!));
      const gate = await pilotDb();
      try {
        const c = await familyFixture(gate);
        const t = await dutyFixture(gate, { capacity: 2, family: c.family });
        for (const s of [first, second]) {
          await s.page.goto(duty(t.id));
          await expect(s.page.getByTestId("signup-form-submit-button")).toBeVisible();
        }
        await gate.query("begin");
        await gate.query("select id from tasks where id=$1 for update", [t.id]);
        const waiting = async () =>
          (
            await one(
              obs,
              "select count(*)::int as n from pg_stat_activity " +
                "where query ilike '%duty_sign_up%' and cardinality(pg_blocking_pids(pid))>0",
            )
          ).n;
        const submits: Promise<unknown>[] = [];
        try {
          const firstSubmit = signup(first.page);
          submits.push(firstSubmit);
          void firstSubmit.catch(() => undefined);
          await expect
            .poll(waiting, {
              timeout: 3500,
              message: "first sign-up waiting on controlled task lock",
            })
            .toBe(1);
          const secondSubmit = signup(second.page);
          submits.push(secondSubmit);
          void secondSubmit.catch(() => undefined);
          await expect
            .poll(waiting, {
              timeout: 3500,
              message: "both signed-in submissions waiting before lock release",
            })
            .toBe(2);
          await info.attach("ordering", {
            contentType: "application/json",
            body: Buffer.from(
              JSON.stringify({
                order,
                simultaneouslyBlocked: 2,
                lock: "task row",
                release: "commit",
              }),
            ),
          });
        } finally {
          await gate.query("commit");
          await Promise.allSettled(submits);
        }
        const winner = await member(gate, order[0]!);
        const loser = await member(gate, order[1]!);
        expect((await places(gate, t.id)).map((p) => p.family_id).sort()).toEqual(
          [winner.family_id, c.family].sort(),
        );
        await second.page.reload();
        await expect(second.page.getByTestId("duty-full-state")).toBeVisible();
        expect(
          (
            await one(
              gate,
              "select count(*)::int as n from notifications where task_id=$1 " +
                "and parent_id=$2 and kind='sign_up_confirmed'",
              [t.id, loser.id],
            )
          ).n,
        ).toBe(0);
      } finally {
        await Promise.all([gate.end(), first.context.close(), second.context.close()]);
      }
    }
  } finally {
    await obs.end();
  }
});

test("IQA-02-03 stale, closed, started and signed-out sign-up paths", async ({ browser }, info) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  const teacher = await session(browser, actor("teacher-1"));
  const anonymous = await session(browser);
  try {
    const old = await dutyFixture(db);
    await a.page.goto(duty(old.id));
    await db.query("update tasks set location='QA másik kijárat' where id=$1", [old.id]);
    await signup(a.page);
    expect(await places(db, old.id)).toHaveLength(0);
    await a.page.reload();
    await signup(a.page);
    expect(await places(db, old.id)).toHaveLength(1);
    const started = await dutyFixture(db, { minutes: -1 });
    const closed = await dutyFixture(db);
    await db.query("update tasks set status='closed' where id=$1", [closed.id]);
    const observations: { scenario: string; offered: boolean; clientRefusal?: boolean }[] = [];
    for (const [scenario, page, t] of [
      ["started", a.page, started],
      ["closed", a.page, closed],
      ["teacher", teacher.page, old],
      ["signed-out", anonymous.page, old],
    ] as const) {
      await page.goto(duty(t.id));
      const offered = await page.getByTestId("signup-form-submit-button").isVisible();
      const effect = { scenario, offered, clientRefusal: undefined as boolean | undefined };
      if (offered && (scenario === "started" || scenario === "closed")) {
        await signup(page);
        effect.clientRefusal = !(await page.getByTestId("signup-form-state-success").isVisible());
      }
      observations.push(effect);
      expect.soft(offered, `${scenario} does not offer sign-up`).toBe(false);
    }
    await info.attach("boundary-controls", {
      contentType: "application/json",
      body: Buffer.from(JSON.stringify(observations)),
    });
    expect(await places(db, started.id)).toHaveLength(0);
    expect(await places(db, closed.id)).toHaveLength(0);
  } finally {
    await Promise.all([
      db.end(),
      a.context.close(),
      teacher.context.close(),
      anonymous.context.close(),
    ]);
  }
});

test("IQA-02-04 pending cancellation holds the place, approval reopens it once", async ({
  browser,
}) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  const b = await session(browser, actor("parent-2"));
  const admin = await session(browser, actor("super-admin"));
  try {
    const c = await familyFixture(db);
    const t = await dutyFixture(db, { capacity: 2, family: c.family });
    await a.page.goto(duty(t.id));
    await signup(a.page);
    await requestCancellation(a.page, t.id, reason);
    const r = await requestRow(db, t.id);
    expect(r.status).toBe("open");
    await b.page.goto(duty(t.id));
    await expect(b.page.getByTestId("duty-full-state")).toBeVisible();
    expect((await places(db, t.id)).map((p) => p.status).sort()).toEqual([
      "active",
      "cancellation_pending",
    ]);
    await a.page.goto(`${duty(t.id)}/lemondas`);
    await expect(a.page.getByTestId("cancellation-request-form-submit-button")).toHaveCount(0);
    await decideCancellation(admin.page, r.id);
    expect((await requestRow(db, t.id)).status).toBe("approved");
    expect(await places(db, t.id)).toHaveLength(1);
    await b.page.reload();
    await signup(b.page);
    expect(await places(db, t.id)).toHaveLength(2);
    expect(
      (
        await one(
          db,
          "select count(*)::int as n from audit_events where target_id=$1 " +
            "and action='approval.approve' and outcome='success'",
          [r.id],
        )
      ).n,
    ).toBe(1);
    const m = await member(db, "parent-1");
    expect(
      (
        await one(
          db,
          "select count(*)::int as n from notifications where parent_id=$1 " +
            "and target_ref=$2 and kind='cancellation_decided'",
          [m.id, r.id],
        )
      ).n,
    ).toBe(1);
  } finally {
    await Promise.all([db.end(), a.context.close(), b.context.close(), admin.context.close()]);
  }
});

test("IQA-02-05 rejection keeps the place and an already loaded opposite verdict is refused", async ({
  browser,
}) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  const admin = await session(browser, actor("super-admin"));
  const stale = await session(browser, actor("super-admin"));
  const teacher = await session(browser, actor("teacher-1"));
  try {
    const m = await member(db, "parent-1");
    const t = await dutyFixture(db, { capacity: 1, family: m.family_id });
    await requestCancellation(a.page, t.id, reason);
    const r = await requestRow(db, t.id);
    await stale.page.goto(`/admin/jovahagyasok/${r.id}`);
    await expect(stale.page.getByTestId("admin-approval-approve-radio")).toBeVisible();
    await teacher.page.goto(`/admin/jovahagyasok/${r.id}`);
    await expect(teacher.page.getByTestId("admin-approval-decision-form")).toHaveCount(0);
    await decideCancellation(admin.page, r.id, false);
    await submit(stale.page, "admin-approval-decision-form-submit-button");
    expect((await requestRow(db, t.id)).status).toBe("rejected");
    expect((await places(db, t.id)).map((p) => p.status)).toEqual(["active"]);
    expect(
      (
        await one(
          db,
          "select count(*)::int as n from audit_events where target_id=$1 " +
            "and action in ('approval.approve','approval.reject') and outcome='success'",
          [r.id],
        )
      ).n,
    ).toBe(1);
  } finally {
    await Promise.all([
      db.end(),
      a.context.close(),
      admin.context.close(),
      stale.context.close(),
      teacher.context.close(),
    ]);
  }
});

test("IQA-02-06 optional reason permits submitting an empty input", async ({ browser }) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  try {
    const m = await member(db, "parent-1");
    const t = await dutyFixture(db, { capacity: 1, family: m.family_id });
    await a.page.goto(`${duty(t.id)}/lemondas`);
    let posts = 0;
    a.page.on("request", (r) => {
      if (r.method() === "POST") posts++;
    });
    const required = await a.page
      .getByTestId("cancellation-reason-input")
      .evaluate((el) => (el as HTMLTextAreaElement).required);
    await a.page.getByTestId("cancellation-request-form-submit-button").click();
    // Wait for the server's answer before reading the database: the count is otherwise read
    // while the request is still being stored.
    await expect(a.page.getByTestId("cancellation-request-form-state-success")).toBeVisible();
    const n = (
      await one(db, "select count(*)::int as n from change_requests where source_task_id=$1", [
        t.id,
      ])
    ).n;
    expect({ required, posts, emptyRequestStored: n }).toEqual({
      required: false,
      posts: 1,
      emptyRequestStored: 1,
    });
  } finally {
    await Promise.all([db.end(), a.context.close()]);
  }
});

test("IQA-02-06 submitted reason survives and is visible to an authorised reviewer", async ({
  browser,
}) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  const admin = await session(browser, actor("super-admin"));
  const teacher = await session(browser, actor("teacher-1"));
  const other = await session(browser, actor("parent-2"));
  try {
    const m = await member(db, "parent-1");
    const t = await dutyFixture(db, { capacity: 1, family: m.family_id });
    await requestCancellation(a.page, t.id, reason);
    const r = await requestRow(db, t.id);
    expect(r.reason).toBe(reason);
    for (const probe of [teacher, other]) {
      await probe.page.goto(`/admin/jovahagyasok/${r.id}`);
      await expect(probe.page.getByText(reason, { exact: true })).toHaveCount(0);
    }
    await admin.page.goto(`/admin/jovahagyasok/${r.id}`);
    await expect(admin.page.getByTestId("admin-approval-decision-form")).toBeVisible();
    const visible = (await admin.page.locator("body").innerText()).includes(reason);
    expect(visible, "the actual decision-maker can see the persisted reason").toBe(true);
  } finally {
    await Promise.all([
      db.end(),
      a.context.close(),
      admin.context.close(),
      teacher.context.close(),
      other.context.close(),
    ]);
  }
});

test("IQA-02-07 approval urgency inside 48 hours and control outside the window", async ({
  browser,
}) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  const admin = await session(browser, actor("super-admin"));
  try {
    const m = await member(db, "parent-1");
    const results = [];
    for (const offset of [49 * 60, 47 * 60]) {
      const t = await dutyFixture(db, { minutes: offset, capacity: 1, family: m.family_id });
      await requestCancellation(a.page, t.id, reason);
      const r = await requestRow(db, t.id);
      await admin.page.goto(`/admin/jovahagyasok/${r.id}`);
      await expect(admin.page.getByTestId("admin-approval-decision-form")).toBeVisible();
      results.push({
        hours: offset / 60,
        urgent: /sürgős/i.test(await admin.page.locator("body").innerText()),
      });
    }
    expect(results).toEqual([
      { hours: 49, urgent: false },
      { hours: 47, urgent: true },
    ]);
  } finally {
    await Promise.all([db.end(), a.context.close(), admin.context.close()]);
  }
});

test("IQA-02-08 sign-up and rejection mail in the isolated catcher", async ({ browser }, info) => {
  const db = await pilotDb();
  const person = actor("parent-1");
  const a = await session(browser, person);
  const admin = await session(browser, actor("super-admin"));
  try {
    const t = await dutyFixture(db);
    await a.page.goto(duty(t.id));
    await signup(a.page);
    await requestCancellation(a.page, t.id, reason);
    const r = await requestRow(db, t.id);
    await decideCancellation(admin.page, r.id, false);
    const m = await member(db, "parent-1");
    await a.page.goto("/szulo/ertesitesek");
    await expect(a.page.getByText(t.title, { exact: false }).first()).toBeVisible();
    assertRunningStack();
    const values = qaEnvironment();
    const timed = (await import(
      pathToFileURL(join(APP, "scripts/timed-run.ts")).href
    )) as typeof import("../../../scripts/timed-run.ts");
    const logs: string[] = [];
    // One pass sends at most 50 emails, oldest first, and earlier tests of the same run leave
    // hundreds waiting. Cancel those (they belong to finished tests) so this test's own two are
    // first in line, then keep delivering (bounded) until both are sent.
    await db.query(
      "update email_deliveries set status='cancelled', finished_at=now() " +
        "where status in ('queued','retry_wait') and target_id not in ($1,$2)",
      [t.id, r.id],
    );
    const delivery = await deliverUntilSent({
      deliverPass: () =>
        timed.main(["--mode", "deliver", "--schema", "worker_1"], {
          ...timed.defaultTimedRunDeps(),
          environment: values,
          readFile: () => undefined,
          log: (line) => logs.push(line),
        }),
      progress: async () => {
        const own = await one(
          db,
          "select count(*) filter (where status <> 'sent')::int as unsent from email_deliveries " +
            "where parent_id=$1 and target_id in ($2,$3)",
          [m.id, t.id, r.id],
        );
        const others = await one(
          db,
          "select count(*)::int as ahead from email_deliveries " +
            "where status in ('queued','retry_wait') and target_id not in ($1,$2)",
          [t.id, r.id],
        );
        return { unsent: Number(own.unsent), ahead: Number(others.ahead) };
      },
    });
    const code = delivery.code;
    const data = await db.query(
      "select kind,status from email_deliveries where parent_id=$1 " +
        "and target_id in ($2,$3) order by kind",
      [m.id, t.id, r.id],
    );
    const inbox = (await messages(person.email)).filter((mail) => mail.Text?.includes(t.title));
    await info.attach("delivery", {
      contentType: "application/json",
      body: Buffer.from(
        JSON.stringify({
          eligibleOutbox: data.rows,
          eligibleMessages: inbox.length,
        }),
      ),
    });
    expect(code).toBe(0);
    expect(
      delivery.unsent,
      `own emails unsent after ${delivery.passes} passes; ${delivery.ahead} older emails still waiting`,
    ).toBe(0);
    expect(data.rows).toHaveLength(2);
    expect(data.rows.every((row) => row.status === "sent")).toBe(true);
    expect(inbox).toHaveLength(2);
    expect(
      inbox.every(
        (mail) => !mail.Text.includes(reason) && mail.Text.includes("http://127.0.0.1:3200/"),
      ),
    ).toBe(true);
  } finally {
    await Promise.all([db.end(), a.context.close(), admin.context.close()]);
  }
});

test("IQA-02-10 pending request is in the decision queue and notification behavior is recorded", async ({
  browser,
}, info) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  const admin = await session(browser, actor("super-admin"));
  try {
    const m = await member(db, "parent-1");
    const t = await dutyFixture(db, { capacity: 1, family: m.family_id });
    await requestCancellation(a.page, t.id, reason);
    const r = await requestRow(db, t.id);
    await admin.page.goto("/admin/jovahagyasok");
    await expect(admin.page.getByText(t.title, { exact: false }).first()).toBeVisible();
    const notifications = await one(
      db,
      "select count(*)::int as n from notifications where target_ref=$1",
      [r.id],
    );
    const outbox = await one(
      db,
      "select count(*)::int as n from email_deliveries where target_id=$1",
      [r.id],
    );
    await info.attach("proactive-notification-observation", {
      contentType: "application/json",
      body: Buffer.from(
        JSON.stringify({
          pendingQueue: true,
          pendingInApp: notifications.n,
          pendingOutbox: outbox.n,
        }),
      ),
    });
  } finally {
    await Promise.all([db.end(), a.context.close(), admin.context.close()]);
  }
});

test("IQA-02-09 rota cancellation empties the week and returns the picked slot", async ({
  browser,
}) => {
  const db = await pilotDb();
  const a = await session(browser, actor("parent-1"));
  const admin = await session(browser, actor("super-admin"));
  try {
    const m = await member(db, "parent-1");
    const weekend = await familyFixture(db);
    const year = await one(
      db,
      "insert into school_years(organization_id,name,starts_on,ends_on,changeover_date) " +
        "values ($1,$2,current_date-2,current_date+300,current_date+302) returning id",
      [m.organization_id, weekend.name],
    );
    const superAdmin = await one(db, "select id from accounts where email=$1", [
      actor("super-admin").email,
    ]);
    const plan = await one(
      db,
      "insert into rota_plans(organization_id,school_year_id,status,published_at,published_by) " +
        "values ($1,$2,'published',now(),$3) returning id",
      [m.organization_id, year.id, superAdmin.id],
    );
    const week = await one(
      db,
      "insert into rota_weeks(organization_id,plan_id,job,week_start,family_id) " +
        "values ($1,$2,'indoor_cleaning',date_trunc('week',now())::date+21,$3) returning id",
      [m.organization_id, plan.id, m.family_id],
    );
    const weekendWeek = await one(
      db,
      "insert into rota_weeks(organization_id,plan_id,job,week_start,family_id) " +
        "values ($1,$2,'weekend_animal_care',date_trunc('week',now())::date+21,$3) returning id",
      [m.organization_id, plan.id, weekend.family],
    );
    const slot = await one(
      db,
      "insert into weekend_slots(organization_id,weekend_week_id,slot) " +
        "values ($1,$2,'saturday_opening') returning id",
      [m.organization_id, weekendWeek.id],
    );
    const inside = await dutyFixture(db, { family: m.family_id, capacity: 1, minutes: 22 * 1440 });
    const opening = await dutyFixture(db, { family: m.family_id, capacity: 1, minutes: 26 * 1440 });
    await db.query("update tasks set origin_kind='rota_week', origin_id=$1 where id=$2", [
      week.id,
      inside.id,
    ]);
    await db.query("update tasks set origin_kind='weekend_slot', origin_id=$1 where id=$2", [
      slot.id,
      opening.id,
    ]);
    await db.query("update assignments set source='weekend_pick' where task_id=$1", [opening.id]);
    await db.query(
      "insert into weekend_picks(organization_id,rota_week_id,weekend_slot_id,source) " +
        "values ($1,$2,$3,'family')",
      [m.organization_id, week.id, slot.id],
    );
    // This special rota fixture uses the signed-in parent's normal application RPC.
    // The test observes the regular admin approval screen after the request is recorded.
    const assignment = await one(db, "select id,version from assignments where task_id=$1", [
      inside.id,
    ]);
    assertRunningStack();
    const env = qaEnvironment();
    const access = (await a.context.cookies()).find((cookie) => cookie.name === "wb_access")?.value;
    if (!access) throw new Error("No signed-in parent session for rota command");
    const submitted = await fetch("http://127.0.0.1:55321/rest/v1/rpc/cancellation_request", {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_ANON_KEY!,
        Authorization: `Bearer ${access}`,
        "Content-Profile": "worker_1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_idempotency_key: randomUUID(),
        p_assignment_id: assignment.id,
        p_expected_version: assignment.version,
        p_reason: reason,
      }),
    });
    expect(submitted.ok).toBe(true);
    expect(((await submitted.json()) as { state: string }).state).toBe("success");
    const request = await requestRow(db, inside.id);
    await decideCancellation(admin.page, request.id);
    expect(
      await one(db, "select family_id,empty_reason from rota_weeks where id=$1", [week.id]),
    ).toEqual({ family_id: null, empty_reason: "cancelled" });
    expect((await places(db, opening.id)).map((p) => p.family_id)).toEqual([weekend.family]);
    expect(
      (
        await one(db, "select count(*)::int as n from weekend_picks where rota_week_id=$1", [
          week.id,
        ])
      ).n,
    ).toBe(0);
  } finally {
    await Promise.all([db.end(), a.context.close(), admin.context.close()]);
  }
});
