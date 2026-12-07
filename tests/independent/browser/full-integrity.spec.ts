import { expect, type TestInfo } from "@playwright/test";
import type pg from "pg";
import { accepted, command, nearDate, rpc, test, version } from "../support/full-target.ts";
import { marker, member, one } from "../support/pilot-fixtures.ts";
import { pilotDb } from "../support/pilot-target.ts";

/** Observe both ordinary application requests waiting on the same fictitious event before opening the gate. */
async function atEventGate<T>(
  db: pg.Client,
  eventId: string,
  first: () => Promise<T>,
  second: () => Promise<T>,
  operations: string[],
  info: TestInfo,
) {
  const observer = await pilotDb(undefined, true);
  const pending: Promise<T>[] = [];
  try {
    await db.query("begin");
    try {
      await db.query("select id from events where id=$1 for update", [eventId]);
      const waiting = async () =>
        (
          await one(
            observer,
            `select count(*)::int as n from pg_stat_activity
        where datname=current_database() and state='active' and wait_event_type='Lock'
          and query similar to $1 and cardinality(pg_blocking_pids(pid))>0`,
            [`%(${operations.join("|")})%`],
          )
        ).n;
      pending.push(first());
      void pending[0]!.catch(() => undefined);
      await expect.poll(waiting, { timeout: 3500 }).toBe(1);
      pending.push(second());
      void pending[1]!.catch(() => undefined);
      await expect.poll(waiting, { timeout: 3500 }).toBe(2);
      await info.attach("observed-event-lock-overlap", {
        body: JSON.stringify({ operations, waiting: 2 }),
        contentType: "application/json",
      });
    } finally {
      await db.query("commit");
      await Promise.allSettled(pending);
    }
    return await Promise.all(pending);
  } finally {
    await observer.end();
  }
}

function eventBody() {
  return {
    title: marker(),
    starts_at: nearDate(10),
    ends_at: nearDate(10.2),
    location: "QA terem",
    status: "planned",
    food_signup_on: true,
  };
}

for (const leader of ["signup", "cancellation"] as const) {
  test(`W1-08 overlapping event sign-up and cancellation with ${leader} reaching the event first`, async ({
    qa,
  }, info) => {
    const admin = await qa.as("super-admin"),
      parent = await qa.as("parent-1");
    const body = eventBody();
    const id = accepted(await rpc(admin, "event_save", command({ p_event: body }))).reference!;
    const eventVersion = await version(qa.db, "events", id);
    const signup = () =>
      rpc(parent, "event_signup_add", command({ p_event_id: id, p_note: null, p_chosen_at: null }));
    const cancel = () =>
      rpc(
        admin,
        "event_save",
        command({ p_event: { ...body, id, expected_version: eventVersion, status: "cancelled" } }),
      );
    const signupLeads = leader === "signup";
    const results = await atEventGate(
      qa.db,
      id,
      signupLeads ? signup : cancel,
      signupLeads ? cancel : signup,
      ["event_signup_add", "event_save"],
      info,
    );
    const [signResult, cancelResult] = signupLeads ? results : [results[1], results[0]];
    accepted(cancelResult!);
    if (signupLeads) accepted(signResult!);
    else expect(signResult?.state).not.toBe("success");
    const signupCount = (
      await one(qa.db, "select count(*)::int as n from event_signups where event_id=$1", [id])
    ).n;
    expect(signupCount).toBe(signupLeads ? 1 : 0);
    expect((await one(qa.db, "select status from events where id=$1", [id])).status).toBe(
      "cancelled",
    );
  });
}

test("W1-06 W1-09 checklist claim note scope, coordinated helper overlap, and attributed completion", async ({
  qa,
}, info) => {
  const admin = await qa.as("super-admin"),
    first = await qa.as("parent-1"),
    second = await qa.as("parent-2"),
    teacher = await qa.as("teacher-1");
  const organiser = (await member(qa.db, "parent-2")).id;
  const id = accepted(await rpc(admin, "event_save", command({ p_event: eventBody() }))).reference!;
  const title = marker();
  const template = accepted(
    await rpc(
      admin,
      "template_save",
      command({
        p_template: {
          name: marker(),
          sections: [{ title: "QA lista", kind: "parents", tasks: [{ title, helpers_needed: 1 }] }],
        },
      }),
    ),
  ).reference!;
  accepted(
    await rpc(
      admin,
      "checklist_copy_template",
      command({ p_event_id: id, p_template_id: template }),
    ),
  );
  const item = await one(
    qa.db,
    "select id from event_checklist_tasks where event_id=$1 and title=$2",
    [id, title],
  );
  const note = marker();
  const claim = (page: typeof first, text: string) =>
    rpc(page, "checklist_claim", command({ p_task_id: item.id, p_note: text, p_chosen_at: null }));
  const [winner, loser] = await atEventGate(
    qa.db,
    id,
    () => claim(first, note),
    () => claim(second, ""),
    ["checklist_claim"],
    info,
  );
  accepted(winner!);
  expect(loser?.state).not.toBe("success");
  const checklist = async (p: typeof first) =>
    JSON.stringify(accepted(await rpc(p, "checklist_get", { p_event_id: id })));
  expect(await checklist(first)).toContain(note);
  expect(await checklist(teacher)).not.toContain(note);
  expect(await checklist(second)).not.toContain(note);
  const roleParams = {
    p_event_id: id,
    p_name: "Szervező",
    p_parent_id: organiser,
    p_person_name: null,
  };
  const role = accepted(
    await rpc(
      admin,
      "event_role_save",
      command({ ...roleParams, p_role_id: null, p_expected_version: null, p_is_organiser: true }),
    ),
  ).reference!;
  expect(await checklist(second)).toContain(note);
  const roleVersion = (await one(qa.db, "select version from event_roles where id=$1", [role]))
    .version;
  accepted(
    await rpc(
      admin,
      "event_role_save",
      command({
        ...roleParams,
        p_role_id: role,
        p_expected_version: roleVersion,
        p_is_organiser: false,
      }),
    ),
  );
  expect(await checklist(second)).not.toContain(note);
  const v = (await one(qa.db, "select version from event_checklist_tasks where id=$1", [item.id]))
    .version;
  const done = () =>
    rpc(first, "checklist_task_mark_done", command({ p_task_id: item.id, p_expected_version: v }));
  accepted(await done());
  expect((await done()).state).not.toBe("success");
  expect(
    await one(
      qa.db,
      `select t.done_by_parent_id,
    (select count(*)::int from checklist_claims where task_id=t.id) as count
    from event_checklist_tasks t where t.id=$1`,
      [item.id],
    ),
  ).toEqual({ done_by_parent_id: (await member(qa.db, "parent-1")).id, count: 1 });
});
