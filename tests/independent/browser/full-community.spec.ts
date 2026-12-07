import { expect, type Page } from "@playwright/test";
import { accepted, command, nearDate, rpc, test, version } from "../support/full-target.ts";
import { groups, marker, member, one } from "../support/pilot-fixtures.ts";

function eventFields(title = marker(), extra = {}) {
  return {
    title,
    starts_at: nearDate(8),
    ends_at: nearDate(8.15),
    location: "QA terem",
    status: "planned",
    food_signup_on: true,
    ...extra,
  };
}

async function event(admin: Page, fields = eventFields()) {
  return accepted(await rpc(admin, "event_save", command({ p_event: fields }))).reference!;
}

async function read(page: Page, name: string, args = {}) {
  return JSON.stringify(accepted(await rpc(page, name, args)));
}

function todoFields(owner: string, topic = marker(), group = false) {
  return {
    topic,
    priority: 2,
    description: "QA közösségi teendő",
    owner_family_id: group ? null : owner,
    owner_group_id: group ? owner : null,
    not_before: nearDate(-1).slice(0, 10),
    deadline: nearDate(10).slice(0, 10),
  };
}

function scheduleFields(group: string, title = marker()) {
  return {
    p_schedule_id: null,
    p_expected_version: null,
    p_title: title,
    p_category: "other",
    p_owner_kind: "group",
    p_working_group_id: group,
    p_family_id: null,
    p_rota_job: null,
    p_interval_count: 7,
    p_start_date: nearDate(1).slice(0, 10),
    p_season_from: null,
    p_season_to: null,
  };
}

async function organiser(admin: Page, id: string, parent: string, label: string) {
  return accepted(
    await rpc(
      admin,
      "event_role_save",
      command({
        p_event_id: id,
        p_role_id: null,
        p_expected_version: null,
        p_name: label,
        p_parent_id: parent,
        p_person_name: null,
        p_is_organiser: true,
      }),
    ),
  ).reference!;
}

function signUp(id: string, note: string) {
  return command({ p_event_id: id, p_note: note, p_chosen_at: null });
}

test("W1-03 coordinator changes their own group items and receives scoped refusals elsewhere", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    coordinator = await qa.as("group-admin-1");
  const owner = await member(qa.db, "group-admin-1");
  const grant = await one(
    qa.db,
    "select scope_id as group_id from app_role_grants where subject_id=$1 and scope_type='group' and revoked_at is null",
    [owner.account_id],
  );
  const { rows } = await qa.db.query(
    "select id from groups where id<>$1 and status='active' order by id limit 1",
    [grant.group_id],
  );
  const other = rows[0]!.id as string;
  for (const [name, args, allowed] of [
    [
      "event_save",
      (group: string) => ({ p_event: eventFields(marker(), { group_id: group }) }),
      true,
    ],
    ["todo_task_save", (group: string) => ({ p_task: todoFields(group, marker(), true) }), true],
    [
      "template_save",
      (group: string) => ({
        p_template: {
          name: marker(),
          working_group_id: group,
          sections: [
            {
              title: "QA Előkészület",
              kind: "parents",
              tasks: [{ title: "QA rendrakás", helpers_needed: 1 }],
            },
          ],
        },
      }),
      false,
    ],
    ["recurring_schedule_save", scheduleFields, false],
  ] as const) {
    await test.step(name, async () => {
      const positive = await rpc(coordinator, name, command(args(grant.group_id)));
      expect
        .soft(positive.state, `${name} accepted for assigned group (${positive.code ?? ""})`)
        .toBe("success");
      if (allowed || positive.state === "success") {
        const denied = await rpc(coordinator, name, command(args(other)));
        expect.soft(denied.state, `${name} denied for separate group`).not.toBe("success");
      }
    });
  }
  expect((await rpc(admin, "working_group_detail", { p_group_id: other })).state).toBe("success");
});

test("W1-05 W1-06 FULL-C03 note access follows event organisers and current role mark", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    writer = await qa.as("parent-1");
  const reader = await qa.as("parent-2"),
    teacher = await qa.as("teacher-1");
  const person = await member(qa.db, "parent-2");
  const id = await event(admin);
  const decoy = await event(admin);
  const note = marker();
  await organiser(admin, decoy, person.id, "Szervező");
  await rpc(writer, "event_signup_add", signUp(id, note)).then(accepted);
  const get = { p_event_id: id };
  expect(await read(writer, "event_get", get)).toContain(note);
  expect(await read(admin, "event_get", get)).toContain(note);
  expect(await read(teacher, "event_get", get)).not.toContain(note);
  expect(await read(reader, "event_get", get)).not.toContain(note);
  const role = await organiser(admin, id, person.id, "Szervező");
  expect(await read(reader, "event_get", get)).toContain(note);
  const row = await one(qa.db, "select version from event_roles where id=$1", [role]);
  accepted(
    await rpc(
      admin,
      "event_role_save",
      command({
        p_event_id: id,
        p_role_id: role,
        p_expected_version: row.version,
        p_name: "Szervező",
        p_parent_id: person.id,
        p_person_name: null,
        p_is_organiser: false,
      }),
    ),
  );
  expect(await read(reader, "event_get", get)).not.toContain(note);
  expect(await read(writer, "event_get", get)).toContain(note);
});

test("W1-07 W1-08 FULL-C01 cancellation keeps existing attendance and ingredient data and closes signups", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    writer = await qa.as("parent-1");
  const outsider = await qa.as("parent-2");
  const title = marker(),
    food = marker();
  const id = await event(admin, eventFields(title));
  const signup = accepted(await rpc(writer, "event_signup_add", signUp(id, ""))).reference!;
  const offer = (person: Page) =>
    rpc(
      person,
      "food_offer_add",
      command({
        p_event_id: id,
        p_category: "bread",
        p_text: food,
        p_has_milk: false,
        p_has_egg: true,
        p_has_garlic: false,
      }),
    );
  const foodOffer = accepted(await offer(writer)).reference!;
  expect(
    await one(qa.db, "select event_id,has_milk,has_egg,has_garlic from food_offers where id=$1", [
      foodOffer,
    ]),
  ).toEqual({ event_id: id, has_milk: false, has_egg: true, has_garlic: false });
  await writer.goto(`/szulo/esemenyek/${id}`);
  await expect(writer.getByRole("heading", { name: title })).toBeVisible();
  expect(await read(outsider, "event_get", { p_event_id: id })).toContain(food);
  accepted(
    await rpc(
      admin,
      "event_save",
      command({
        p_event: eventFields(title, {
          id,
          expected_version: await version(qa.db, "events", id),
          status: "cancelled",
        }),
      }),
    ),
  );
  expect(await read(outsider, "event_get", { p_event_id: id })).toContain(food);
  expect((await rpc(outsider, "event_signup_add", signUp(id, ""))).state).not.toBe("success");
  expect((await offer(outsider)).state).not.toBe("success");
  const row = await one(qa.db, "select version from event_signups where id=$1", [signup]);
  accepted(
    await rpc(
      writer,
      "event_signup_withdraw",
      command({ p_signup_id: signup, p_expected_version: row.version }),
    ),
  );
  expect((await one(qa.db, "select status from events where id=$1", [id])).status).toBe(
    "cancelled",
  );
});

test("FULL-C02 W1-09 template copy honours season and a single remaining helper place", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    first = await qa.as("parent-1"),
    second = await qa.as("parent-2");
  const ordinary = marker(),
    summer = marker();
  const template = accepted(
    await rpc(
      admin,
      "template_save",
      command({
        p_template: {
          name: marker(),
          default_lead_days: 4,
          sections: [
            {
              title: "Előkészület",
              kind: "parents",
              tasks: [
                { title: ordinary, helpers_needed: 1 },
                { title: summer, helpers_needed: 1, summer_only: true },
              ],
            },
          ],
        },
      }),
    ),
  ).reference!;
  const id = await event(admin);
  const summerEvent = await event(admin, eventFields(marker(), { is_summer: true }));
  for (const target of [id, summerEvent])
    accepted(
      await rpc(
        admin,
        "checklist_copy_template",
        command({ p_event_id: target, p_template_id: template }),
      ),
    );
  const projection = await read(first, "checklist_get", { p_event_id: id });
  expect(projection).toContain(ordinary);
  expect(projection).not.toContain(summer);
  expect(await read(first, "checklist_get", { p_event_id: summerEvent })).toContain(summer);
  const item = await one(
    qa.db,
    "select id,version from event_checklist_tasks where title=$1 and event_id=$2",
    [ordinary, id],
  );
  const claim = (p: Page) =>
    rpc(p, "checklist_claim", command({ p_task_id: item.id, p_note: null, p_chosen_at: null }));
  const results = await Promise.all([claim(first), claim(second)]);
  expect(results.filter((entry) => entry.state === "success")).toHaveLength(1);
  expect(
    (
      await one(qa.db, "select count(*)::int as n from checklist_claims where task_id=$1", [
        item.id,
      ])
    ).n,
  ).toBe(1);
  const current = await one(qa.db, "select version from event_checklist_tasks where id=$1", [
    item.id,
  ]);
  accepted(
    await rpc(
      results[0]!.state === "success" ? first : second,
      "checklist_task_mark_done",
      command({ p_task_id: item.id, p_expected_version: current.version }),
    ),
  );
});

test("FULL-C04 family to-do is editable by its owner and retains claim/completion history", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    second = await qa.as("parent-2");
  const person = await member(qa.db, "parent-1");
  const task = todoFields(person.family_id);
  const id = accepted(await rpc(admin, "todo_task_save", command({ p_task: task }))).reference!;
  expect(await read(parent, "todo_get", { p_task_id: id })).toContain(task.topic);
  const run = (p: Page, name: string, expected: number) =>
    rpc(p, name, command({ p_task_id: id, p_expected_version: expected }));
  const initial = await version(qa.db, "todo_tasks", id);
  expect((await run(second, "todo_task_claim", initial)).state).not.toBe("success");
  accepted(await run(parent, "todo_task_claim", initial));
  expect(await read(parent, "my_tasks_get")).toContain(task.topic);
  accepted(await run(parent, "todo_task_mark_done", await version(qa.db, "todo_tasks", id)));
  expect((await one(qa.db, "select status from todo_tasks where id=$1", [id])).status).toBe("done");
  accepted(await run(parent, "todo_task_undo_done", await version(qa.db, "todo_tasks", id)));
  accepted(await run(parent, "todo_task_give_back", await version(qa.db, "todo_tasks", id)));
});

test("FULL-C05 repeating an event pull creates one linked checklist item", async ({ qa }) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const person = await member(qa.db, "parent-1");
  const task = todoFields(person.family_id);
  const id = accepted(await rpc(admin, "todo_task_save", command({ p_task: task }))).reference!;
  const target = await event(admin);
  const args = command({
    p_event_id: target,
    p_todo_ids: [id],
    p_expected_versions: [await version(qa.db, "todo_tasks", id)],
  });
  expect((await rpc(parent, "todo_pull_to_event", args)).state).not.toBe("success");
  const first = accepted(await rpc(admin, "todo_pull_to_event", args));
  expect(await rpc(admin, "todo_pull_to_event", args)).toMatchObject({
    state: "success",
    reference: first.reference,
  });
  expect(
    (
      await one(
        qa.db,
        "select count(*)::int as n from event_checklist_tasks where title=$1 and event_id=$2",
        [task.topic, target],
      )
    ).n,
  ).toBe(1);
});

test("FULL-C06 FULL-C07 FULL-D01 catalogue, concurrent borrowing, owner return, and watcher notice", async ({
  qa,
}) => {
  const owner = await qa.as("parent-1"),
    borrower = await qa.as("parent-2"),
    other = await qa.as("group-admin-1");
  const title = marker();
  const fields = {
    p_title: title,
    p_authors: "Fiktív Szerző",
    p_description: "Fiktív leírás",
    p_owner_parent_id: (await member(qa.db, "parent-1")).id,
  };
  const id = accepted(await rpc(owner, "library_book_add", command(fields))).reference!;
  await owner.goto("/szulo/konyvtar");
  await expect(owner.getByRole("link", { name: title, exact: true })).toBeVisible();
  const current = async () =>
    (await one(qa.db, "select version from books where id=$1", [id])).version as number;
  const update = command({
    ...fields,
    p_book_id: id,
    p_expected_version: await current(),
    p_description: "QA új leírás",
  });
  expect((await rpc(borrower, "library_book_change", update)).state).not.toBe("success");
  accepted(
    await rpc(
      owner,
      "library_book_change",
      command({
        ...fields,
        p_book_id: id,
        p_expected_version: await current(),
        p_description: "QA új leírás",
      }),
    ),
  );
  const v = await current();
  const borrow = (p: Page) =>
    rpc(
      p,
      "library_book_borrow",
      command({ p_book_id: id, p_expected_version: v, p_until: nearDate(10).slice(0, 10) }),
    );
  const results = await Promise.all([borrow(borrower), borrow(other)]);
  expect(results.filter((entry) => entry.state === "success")).toHaveLength(1);
  const watcher = results[0]!.state === "success" ? other : borrower;
  const loan = await one(
    qa.db,
    "select until::text as until from loans where book_id=$1 and returned_at is null",
    [id],
  );
  expect(loan.until).toBe(nearDate(10).slice(0, 10));
  const watch = command({ p_book_id: id });
  accepted(await rpc(watcher, "library_watch_add", watch));
  await rpc(watcher, "library_watch_add", watch);
  const returnArgs = { p_book_id: id, p_expected_version: await current() };
  expect((await rpc(watcher, "library_book_return", command(returnArgs))).state).not.toBe(
    "success",
  );
  accepted(await rpc(owner, "library_book_return", command(returnArgs)));
  expect(
    (
      await one(qa.db, "select (returned_at is not null) as returned from loans where book_id=$1", [
        id,
      ])
    ).returned,
  ).toBe(true);
  expect(await read(watcher, "notification_list")).toContain(title);
  expect(await read(owner, "notification_list")).not.toContain(title);
});

test("FULL-C01 for teacher and parent, event list uses actual future and past views", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    teacher = await qa.as("teacher-1"),
    parent = await qa.as("parent-1");
  const [group] = await groups(qa.db);
  const future = marker(),
    past = marker();
  await event(admin, eventFields(future));
  await event(
    admin,
    eventFields(past, {
      group_id: group!.id,
      starts_at: nearDate(-8),
      ends_at: nearDate(-7.8),
      status: "planned",
    }),
  );
  for (const actor of [teacher, parent]) {
    expect(await read(actor, "event_list", { p_past: false })).toContain(future);
    expect(await read(actor, "event_list", { p_past: true })).not.toContain(future);
  }
  expect(await read(admin, "event_list", { p_past: true })).toContain(past);
});
