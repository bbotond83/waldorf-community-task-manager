import { arch, platform } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect } from "@playwright/test";
import { APP, assertRunningStack, qaEnvironment } from "../../../scripts/qa/cli.ts";
import { accepted, command, nearDate, rpc, test, version } from "../support/full-target.ts";
import {
  acceptInvitation,
  dutyFixture,
  familyFixture,
  marker,
  member,
  one,
  removeFamily,
  sendInvitation,
} from "../support/pilot-fixtures.ts";
import { actor, messages, submit } from "../support/pilot-target.ts";

test("FULL-D02 FULL-D03 timed runner processes a failed QA notice and returns to a single real delivery", async ({
  qa,
}, info) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    outsider = await qa.as("parent-2");
  const person = await member(qa.db, "parent-1");
  const duty = await dutyFixture(qa.db, { minutes: 7200, family: person.family_id });
  const kind = await one(
    qa.db,
    "select kind,target_type from notice_kinds where kind='sign_up_confirmed'",
  );
  const notice = await one(
    qa.db,
    `insert into notifications (organization_id,parent_id,kind,target_type,target_ref,task_id,task_starts_at,dedupe_key)
    select organization_id,$2,$3,$4,id,id,starts_at,$5 from tasks where id=$1 returning id`,
    [duty.id, person.id, kind.kind, kind.target_type, `qa-delivery-${duty.id}`],
  );
  const delivery = await one(
    qa.db,
    `insert into email_deliveries(organization_id,notice_id,parent_id,kind,target_type,target_id,item_date,next_attempt_at)
    select organization_id,id,parent_id,kind,target_type,target_ref,task_starts_at::date,now()-interval '1 day' from notifications where id=$1 returning id`,
    [notice.id],
  );
  assertRunningStack();
  const timed = (await import(
    pathToFileURL(join(APP, "scripts/timed-run.ts")).href
  )) as typeof import("../../../scripts/timed-run.ts");
  const base = timed.defaultTimedRunDeps();
  const address = actor("parent-1").email;
  const logs: string[] = [];
  async function run(mode: string, reject = false) {
    return timed.main(["--mode", mode, "--schema", "worker_1"], {
      ...base,
      environment: qaEnvironment(),
      readFile: () => undefined,
      log: (s) => logs.push(s),
      createTransport: (options) => {
        const local = base.createTransport(options);
        return {
          send: async (mail, sendOptions) => {
            if (reject && mail.to === address && mail.text.includes(duty.title))
              throw new Error("QA synthetic recipient fault");
            return local.send(mail, sendOptions);
          },
        };
      },
    });
  }
  for (const n of [1, 2, 3]) {
    if (n > 1)
      await qa.db.query(
        "update email_deliveries set next_attempt_at=now()-interval '1 day' where id=$1 and status='retry_wait'",
        [delivery.id],
      );
    expect(await run("deliver", true), logs.at(-1)).toBe(1);
    expect(
      await one(qa.db, "select attempts_in_round,status from email_deliveries where id=$1", [
        delivery.id,
      ]),
    ).toMatchObject({
      attempts_in_round: n,
      status: n < 3 ? "retry_wait" : "failed",
    });
  }
  expect(logs.join("\n")).not.toContain(address);
  expect(logs.join("\n")).not.toContain(duty.title);
  expect((await messages(address)).filter((m) => m.Text?.includes(duty.title))).toHaveLength(0);
  const retry = command({
    p_kind: kind.kind,
    p_target_type: kind.target_type,
    p_target_id: duty.id,
    p_expected: [{ id: delivery.id, try_count: 3 }],
  });
  expect((await rpc(outsider, "delivery_retry", retry)).state).not.toBe("success");
  await admin.goto("/admin/emlekeztetok");
  await expect(admin.getByRole("heading", { name: "Kézbesítési hibák", level: 1 })).toBeVisible();
  const button = `admin-reminder-retry-${kind.kind}-${duty.id}-submit-button`;
  await expect(admin.getByTestId(button)).toBeVisible();
  expect(await admin.locator("main").innerText()).not.toContain(address);
  await submit(admin, button);
  await expect(admin.getByText("Az újrapróbálás elindult.")).toBeVisible();
  await qa.db.query(
    "update email_deliveries set next_attempt_at=now()-interval '1 day' where id=$1 and status='queued'",
    [delivery.id],
  );
  expect(await run("deliver")).toBe(0);
  expect(await run("deliver")).toBe(0);
  expect(
    await one(qa.db, "select attempts_in_round,round,status from email_deliveries where id=$1", [
      delivery.id,
    ]),
  ).toMatchObject({
    attempts_in_round: 1,
    round: 2,
    status: "sent",
  });
  const result = await messages(address);
  expect(result.filter((m) => m.Text?.includes(duty.title))).toHaveLength(1);
  const notifications = (p: typeof parent) => rpc(p, "notification_list");
  expect(JSON.stringify(await notifications(parent))).toContain(duty.title);
  expect(JSON.stringify(await notifications(outsider))).not.toContain(duty.title);
  accepted(await rpc(parent, "notification_mark_read", { p_notification_id: notice.id }));
  expect(
    (
      await one(qa.db, "select read_at is not null as seen from notifications where id=$1", [
        notice.id,
      ])
    ).seen,
  ).toBe(true);
  await info.attach("timed-run-counts", { body: logs.join("\n"), contentType: "text/plain" });
});

test("FULL-E03 measures five warm runs for three lists with twenty new fictional families and a full year", async ({
  qa,
}, info) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const ids: string[] = [];
  for (let n = 0; n < 20; n++) ids.push((await familyFixture(qa.db)).family);
  const school = await one(
    qa.db,
    `insert into school_years(organization_id,name,starts_on,ends_on,changeover_date)
    select id,$1,date_trunc('week', current_date)::date, current_date+303,current_date+305 from organizations returning id`,
    [marker()],
  );
  const fixture = await one(
    qa.db,
    "select count(*)::int as n from families where id=any($1::uuid[])",
    [ids],
  );
  expect(fixture.n).toBe(20);
  const plan = accepted(
    await rpc(admin, "rota_plan_make", command({ p_school_year_id: school.id })),
  ).reference!;
  const weeks = await one(
    qa.db,
    "select count(distinct week_start)::int as n from rota_weeks where plan_id=$1",
    [plan],
  );
  expect(weeks.n).toBeGreaterThanOrEqual(40);
  const timings: Record<string, { firstMs: number; warmMs: number[]; medianMs: number }> = {};
  for (const [page, route, target] of [
    [admin, "/admin/nyilvantartasok", "main"],
    [parent, "/szulo/esemenyek", "main"],
    [parent, "/szulo/konyvtar", "main"],
  ] as const) {
    const sample: number[] = [];
    for (let n = 0; n < 6; n++) {
      const before = performance.now();
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.ok()).toBe(true);
      expect(new URL(page.url()).pathname).toBe(route);
      await expect(page.locator(target)).toBeVisible();
      sample.push(Math.round(performance.now() - before));
    }
    const warm = sample.slice(1);
    const median = [...warm].sort((a, b) => a - b)[2]!;
    timings[route] = { firstMs: sample[0]!, warmMs: warm, medianMs: median };
    expect.soft(median, `warm median for ${route}`).toBeLessThan(2000);
  }
  await info.attach("representative-list-timings", {
    body: JSON.stringify(
      {
        platform: platform(),
        architecture: arch(),
        newFamilies: fixture.n,
        yearWeeks: weeks.n,
        timings,
      },
      null,
      2,
    ),
    contentType: "application/json",
  });
});

test("FULL-D05 a removed family loses live cross-feature links while event and task history survives", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    subject = await qa.as(),
    reader = await qa.as("parent-2");
  const fixture = await familyFixture(qa.db);
  const person = fixture.parents[0]!;
  await acceptInvitation(subject, await sendInvitation(admin, fixture.family, person), person);
  const notice = marker(),
    attendance = marker(),
    food = marker();
  const starts = nearDate(10),
    ends = nearDate(10.2);
  const eventId = accepted(
    await rpc(
      admin,
      "event_save",
      command({
        p_event: {
          title: marker(),
          status: "planned",
          starts_at: starts,
          ends_at: ends,
          food_signup_on: true,
        },
      }),
    ),
  ).reference!;
  accepted(
    await rpc(
      admin,
      "event_notices_save",
      command({
        p_event_id: eventId,
        p_expected_version: await version(qa.db, "events", eventId),
        p_notices: [notice],
      }),
    ),
  );
  expect(JSON.stringify(await rpc(reader, "event_get", { p_event_id: eventId }))).toContain(notice);
  const signup = accepted(
    await rpc(
      subject,
      "event_signup_add",
      command({ p_event_id: eventId, p_note: attendance, p_chosen_at: null }),
    ),
  ).reference!;
  const offer = accepted(
    await rpc(
      subject,
      "food_offer_add",
      command({
        p_event_id: eventId,
        p_category: "bread",
        p_text: food,
        p_has_milk: false,
        p_has_egg: true,
        p_has_garlic: false,
      }),
    ),
  ).reference!;
  const role = accepted(
    await rpc(
      admin,
      "event_role_save",
      command({
        p_event_id: eventId,
        p_role_id: null,
        p_expected_version: null,
        p_name: "Szervező",
        p_parent_id: person.id,
        p_person_name: null,
        p_is_organiser: true,
      }),
    ),
  ).reference!;
  const book = accepted(
    await rpc(
      subject,
      "library_book_add",
      command({
        p_title: marker(),
        p_authors: "Fiktív szerző",
        p_description: "QA",
        p_owner_parent_id: person.id,
      }),
    ),
  ).reference!;
  const task = accepted(
    await rpc(
      admin,
      "todo_task_save",
      command({ p_task: { topic: marker(), owner_family_id: fixture.family, priority: 2 } }),
    ),
  ).reference!;
  accepted(
    await rpc(
      subject,
      "todo_task_claim",
      command({ p_task_id: task, p_expected_version: await version(qa.db, "todo_tasks", task) }),
    ),
  );
  await removeFamily(admin, fixture.family);
  expect(
    await one(qa.db, "select parent_id,family_id,note from event_signups where id=$1", [signup]),
  ).toEqual({ parent_id: null, family_id: null, note: null });
  expect(await one(qa.db, "select parent_id,text from food_offers where id=$1", [offer])).toEqual({
    parent_id: null,
    text: "—",
  });
  expect(
    await one(qa.db, "select parent_id,is_organiser from event_roles where id=$1", [role]),
  ).toEqual({ parent_id: null, is_organiser: false });
  expect(
    (await one(qa.db, "select owner_parent_id from books where id=$1", [book])).owner_parent_id,
  ).toBeNull();
  expect(
    await one(
      qa.db,
      "select claimant_parent_id,needs_attention,status from todo_tasks where id=$1",
      [task],
    ),
  ).toEqual({
    claimant_parent_id: null,
    needs_attention: true,
    status: "open",
  });
  const audit = (
    await qa.db.query("select action,outcome,details from audit_events where target_id=$1", [
      fixture.family,
    ])
  ).rows;
  expect(audit).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ action: "event.removal_applied", outcome: "success" }),
      expect.objectContaining({ action: "library_removal_applied", outcome: "success" }),
    ]),
  );
  expect(JSON.stringify(audit)).not.toContain(person.email);
  expect(JSON.stringify(await rpc(reader, "event_get", { p_event_id: eventId }))).not.toContain(
    food,
  );
});

test("FULL-D02 actual daily and Friday passes record successful results and a same-day repeat keeps one reminder", async ({
  qa,
}, info) => {
  const person = await member(qa.db, "parent-1");
  const duty = await dutyFixture(qa.db, { minutes: 1320, family: person.family_id });
  const timed = (await import(
    pathToFileURL(join(APP, "scripts/timed-run.ts")).href
  )) as typeof import("../../../scripts/timed-run.ts");
  const base = timed.defaultTimedRunDeps(),
    logs: string[] = [];
  assertRunningStack();
  const count = async () =>
    (
      await one(
        qa.db,
        "select count(*)::int as n from notifications where task_id=$1 and parent_id=$2 and kind='reminder_24h'",
        [duty.id, person.id],
      )
    ).n;
  // This fixture represents a duty within the 24-hour window. Register its normal queued reminder.
  await qa.db.query("select reminder_plan($1)", [duty.id]);
  for (const mode of ["daily", "daily", "friday_noon"])
    expect
      .soft(
        await timed.main(["--mode", mode, "--schema", "worker_1"], {
          ...base,
          environment: qaEnvironment(),
          readFile: () => undefined,
          log: (s) => logs.push(s),
        }),
        mode,
      )
      .toBe(0);
  expect(await count()).toBe(1);
  await info.attach("scheduled-pass-counts", { body: logs.join("\n"), contentType: "text/plain" });
});

test("FULL-D02 published rota hours stay on Budapest calendar time across both daylight-saving changes", async ({
  qa,
}) => {
  for (const [monday, localEnd, utcEnd, duration] of [
    ["2027-03-22", "2027-03-29 00:00", "2027-03-28 22:00", 167],
    ["2027-10-25", "2027-11-01 00:00", "2027-10-31 23:00", 169],
  ] as const) {
    const row = await one(
      qa.db,
      `select to_char(ends_at at time zone 'Europe/Budapest','YYYY-MM-DD HH24:MI') as local_end,
      to_char(ends_at at time zone 'UTC','YYYY-MM-DD HH24:MI') as utc_end,
      extract(epoch from (ends_at-starts_at))::int/3600 as duration_hours,
      to_char(friday_noon at time zone 'Europe/Budapest','Dy HH24:MI') as local_cutoff
      from rota_week_times($1::date)`,
      [monday],
    );
    expect(row).toMatchObject({
      local_end: localEnd,
      utc_end: utcEnd,
      duration_hours: duration,
      local_cutoff: "Fri 12:00",
    });
  }
});
