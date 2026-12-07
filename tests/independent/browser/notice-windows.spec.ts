import { expect, type Page } from "@playwright/test";
import type pg from "pg";
import { accepted, command, rpc, test, version } from "../support/full-target.ts";
import { marker, member, one } from "../support/pilot-fixtures.ts";

type Check = "event_lead_notice_check" | "checklist_unclaimed_check" | "todo_deadline_reminder";

async function probe<T>(db: pg.Client, run: () => Promise<T>) {
  // The actual timed check can visit other fixtures. Roll back every simulated-time write.
  // The application, database and Auth clocks keep their real time.
  await db.query("begin");
  try {
    expect((await one(db, "select platform_caller_is_system() as system")).system).toBe(true);
    return await run();
  } finally {
    await db.query("rollback");
  }
}

async function check(db: pg.Client, name: Check, moment: string) {
  await db.query(`select ${name}($1::timestamptz)`, [moment]);
}

async function notices(db: pg.Client, id: string, kind: string) {
  const { rows } = await db.query<{ parent_id: string; queued: boolean }>(
    `select n.parent_id,d.id is not null as queued from notifications n
     left join email_deliveries d on d.notice_id=n.id and d.status='queued'
     where n.target_ref=$1 and n.kind=$2 order by n.parent_id`,
    [id, kind],
  );
  return rows;
}

async function createEvent(
  admin: Page,
  title: string,
  date: string,
  extras: Record<string, unknown> = {},
) {
  const result = await rpc(
    admin,
    "event_save",
    command({
      p_event: {
        title,
        location: "QA terem",
        status: "planned",
        starts_at: `${date}T10:00:00+01:00`,
        ends_at: `${date}T12:00:00+01:00`,
        ...extras,
      },
    }),
  );
  return accepted(result).reference!;
}

test("HANDOFF-NOT-01 event lead-time opens at Budapest midnight, includes the intended community and sends once", async ({
  qa,
}, info) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const a = await member(qa.db, "parent-1"),
    b = await member(qa.db, "parent-2");
  const title = marker();
  const id = await createEvent(admin, title, "2027-03-30", { notice_lead_days: 2 });
  const control = await createEvent(admin, marker(), "2027-03-30");
  const kind = "event_lead_time";
  const evidence = await probe(qa.db, async () => {
    await check(qa.db, "event_lead_notice_check", "2027-03-27T22:59:59Z");
    expect(await notices(qa.db, id, kind)).toHaveLength(0);
    await check(qa.db, "event_lead_notice_check", "2027-03-27T23:00:00Z");
    const opened = await notices(qa.db, id, kind);
    expect(opened).toEqual(
      expect.arrayContaining([
        { parent_id: a.id, queued: true },
        { parent_id: b.id, queued: true },
      ]),
    );
    expect(new Set(opened.map((row) => row.parent_id)).size).toBe(opened.length);
    await check(qa.db, "event_lead_notice_check", "2027-03-28T22:00:00Z");
    expect(await notices(qa.db, id, kind)).toEqual(opened);
    expect(await notices(qa.db, control, kind)).toHaveLength(0);
    const link = (
      await one(qa.db, "select path from notice_describe($1,'event',$2,$3)", [kind, id, a.id])
    ).path;
    expect(link).toBe(`/szulo/esemenyek/${id}`);
    return { link, communityRecipients: opened.length };
  });
  await parent.goto(evidence.link);
  await expect(parent.getByRole("heading", { name: title })).toBeVisible();
  await info.attach("notice-window", {
    body: JSON.stringify({
      exactOpeningUtc: "2027-03-27T23:00:00Z",
      communityRecipients: evidence.communityRecipients,
      repeatProduced: 0,
      noLeadControl: 0,
      deepLink: true,
    }),
    contentType: "application/json",
  });
});

test("HANDOFF-NOT-02 checklist reminder opens for organisers only and closes after the deadline day", async ({
  qa,
}, info) => {
  const admin = await qa.as("super-admin");
  const organiser = await member(qa.db, "parent-1"),
    other = await member(qa.db, "parent-2");
  const deadline = "2027-10-31";
  const id = await createEvent(admin, marker(), "2027-11-04", { signup_deadline: deadline });
  const closed = await createEvent(admin, marker(), "2027-11-04", { signup_deadline: deadline });
  const template = accepted(
    await rpc(
      admin,
      "template_save",
      command({
        p_template: {
          name: marker(),
          sections: [
            {
              title: "QA szakasz",
              kind: "parents",
              tasks: [{ title: marker(), helpers_needed: 1 }],
            },
          ],
        },
      }),
    ),
  ).reference!;
  for (const event of [id, closed]) {
    accepted(
      await rpc(
        admin,
        "checklist_copy_template",
        command({ p_event_id: event, p_template_id: template }),
      ),
    );
    accepted(
      await rpc(
        admin,
        "event_role_save",
        command({
          p_event_id: event,
          p_role_id: null,
          p_expected_version: null,
          p_name: "Szervező",
          p_parent_id: organiser.id,
          p_person_name: null,
          p_is_organiser: true,
        }),
      ),
    );
  }
  await probe(qa.db, async () => {
    const kind = "checklist_unclaimed";
    await check(qa.db, "checklist_unclaimed_check", "2027-10-27T21:59:59Z");
    expect(await notices(qa.db, id, kind)).toHaveLength(0);
    // Keep the freshly eligible closing control outside earlier runs without changing any clock.
    await qa.db.query("update events set signup_deadline=null where id=$1", [closed]);
    await check(qa.db, "checklist_unclaimed_check", "2027-10-27T22:00:00Z");
    const first = await notices(qa.db, id, kind);
    expect(first).toContainEqual({ parent_id: organiser.id, queued: true });
    expect(first.map((row) => row.parent_id)).not.toContain(other.id);
    await check(qa.db, "checklist_unclaimed_check", "2027-10-31T22:59:59Z");
    expect(await notices(qa.db, id, kind)).toEqual(first);
    await qa.db.query("update events set signup_deadline=$2 where id=$1", [closed, deadline]);
    await check(qa.db, "checklist_unclaimed_check", "2027-10-31T23:00:00Z");
    expect(await notices(qa.db, closed, kind)).toHaveLength(0);
    await qa.db.query("update events set signup_deadline='2027-11-01' where id=$1", [id]);
    await check(qa.db, "checklist_unclaimed_check", "2027-10-31T23:00:00Z");
    expect(
      (await notices(qa.db, id, kind)).filter((row) => row.parent_id === organiser.id),
    ).toHaveLength(2);
  });
  await info.attach("notice-window", {
    body: JSON.stringify({
      exactOpeningUtc: "2027-10-27T22:00:00Z",
      exactClosingUtc: "2027-10-31T23:00:00Z",
      ordinaryParentExcluded: true,
      repeatProduced: 0,
      rescheduleProduced: 1,
    }),
    contentType: "application/json",
  });
});

test("HANDOFF-NOT-03 todo due reminder is claimant-only, excludes expired and unclaimed tasks and supplies a working deep link", async ({
  qa,
}, info) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const a = await member(qa.db, "parent-1");
  const topic = marker(),
    kind = "todo_due";
  const make = async (title: string, claimed: boolean) => {
    const id = accepted(
      await rpc(
        admin,
        "todo_task_save",
        command({
          p_task: {
            topic: title,
            owner_family_id: a.family_id,
            priority: 2,
            deadline: "2027-10-31",
          },
        }),
      ),
    ).reference!;
    if (claimed)
      accepted(
        await rpc(
          parent,
          "todo_task_claim",
          command({ p_task_id: id, p_expected_version: await version(qa.db, "todo_tasks", id) }),
        ),
      );
    return id;
  };
  const id = await make(topic, true),
    unclaimed = await make(marker(), false),
    closed = await make(marker(), true);
  const link = await probe(qa.db, async () => {
    await check(qa.db, "todo_deadline_reminder", "2027-10-27T21:59:59Z");
    expect(await notices(qa.db, id, kind)).toHaveLength(0);
    await qa.db.query("update todo_tasks set deadline=null where id=$1", [closed]);
    await check(qa.db, "todo_deadline_reminder", "2027-10-27T22:00:00Z");
    expect(await notices(qa.db, id, kind)).toEqual([{ parent_id: a.id, queued: true }]);
    expect(await notices(qa.db, unclaimed, kind)).toHaveLength(0);
    await check(qa.db, "todo_deadline_reminder", "2027-10-31T22:59:59Z");
    expect(await notices(qa.db, id, kind)).toEqual([{ parent_id: a.id, queued: true }]);
    await qa.db.query("update todo_tasks set deadline='2027-10-31' where id=$1", [closed]);
    await check(qa.db, "todo_deadline_reminder", "2027-10-31T23:00:00Z");
    expect(await notices(qa.db, closed, kind)).toHaveLength(0);
    await qa.db.query("update todo_tasks set deadline='2027-11-01' where id=$1", [id]);
    await check(qa.db, "todo_deadline_reminder", "2027-10-31T23:00:00Z");
    expect(await notices(qa.db, id, kind)).toEqual([
      { parent_id: a.id, queued: true },
      { parent_id: a.id, queued: true },
    ]);
    return (
      await one(qa.db, "select path from notice_describe($1,'todo_task',$2,$3)", [kind, id, a.id])
    ).path;
  });
  expect(link).toBe(`/szulo/teendok/${id}`);
  await parent.goto(link);
  await expect(parent.getByRole("heading", { name: topic })).toBeVisible();
  await info.attach("notice-window", {
    body: JSON.stringify({
      exactOpeningUtc: "2027-10-27T22:00:00Z",
      exactClosingUtc: "2027-10-31T23:00:00Z",
      claimantOnly: true,
      repeatProduced: 0,
      rescheduleProduced: 1,
      deepLink: true,
    }),
    contentType: "application/json",
  });
});
