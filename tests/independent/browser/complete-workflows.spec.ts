import { expect, type Page, type TestInfo } from "@playwright/test";
import type pg from "pg";
import { accepted, command, nearDate, rpc, test, version } from "../support/full-target.ts";
import {
  dutyFixture,
  familyFixture,
  marker,
  member,
  one,
  places,
  removeFamily,
} from "../support/pilot-fixtures.ts";
import { pilotDb } from "../support/pilot-target.ts";

const operation = (p: Page, name: string, args: Record<string, unknown>) =>
  rpc(p, name, command(args));
const read = async (p: Page, name: string, args: Record<string, unknown> = {}) =>
  JSON.stringify(accepted(await rpc(p, name, args)));
const write = async (p: Page, name: string, args: Record<string, unknown>) =>
  accepted(await operation(p, name, args)).reference!;
const rowVersion = async (
  db: pg.Client,
  table:
    | "event_signups"
    | "food_offers"
    | "checklist_templates"
    | "books"
    | "loans"
    | "break_weeks"
    | "lifecycle_holds"
    | "info_sections"
    | "event_checklist_tasks",
  id: string,
) => (await one(db, `select version from ${table} where id=$1`, [id])).version as number;

function eventFields(extra: Record<string, unknown> = {}) {
  return {
    title: marker(),
    starts_at: nearDate(8),
    ends_at: nearDate(8.15),
    location: "QA terem",
    status: "planned",
    food_signup_on: true,
    ...extra,
  };
}
function templateFields(name = marker(), title = marker()) {
  return {
    name,
    sections: [{ title: "QA szakasz", kind: "parents", tasks: [{ title, helpers_needed: 2 }] }],
  };
}
async function school(db: pg.Client) {
  return await one(
    db,
    `insert into school_years(organization_id,name,starts_on,ends_on,changeover_date)
    select id,$1,date_trunc('week', current_date)::date, current_date+43,current_date+6 from organizations returning id, starts_on::text, ends_on::text, changeover_date::text`,
    [marker()],
  );
}
async function bothWaiting<T>(
  db: pg.Client,
  lock: () => Promise<unknown>,
  name: string,
  first: () => Promise<T>,
  second: () => Promise<T>,
  info: TestInfo,
) {
  const observer = await pilotDb(undefined, true),
    pending: Promise<T>[] = [];
  try {
    await db.query("begin");
    try {
      await lock();
      for (const action of [first, second]) {
        const request = action();
        pending.push(request);
        void request.catch(() => undefined);
        await expect
          .poll(
            async () =>
              (
                await one(
                  observer,
                  `select count(*)::int as n from pg_stat_activity where
         datname=current_database() and state='active' and query similar to $1 and cardinality(pg_blocking_pids(pid))>0`,
                  [name],
                )
              ).n,
            { timeout: 3500 },
          )
          .toBe(pending.length);
      }
      await info.attach("observed-waiters", {
        contentType: "application/json",
        body: JSON.stringify({ waiting: pending.length, ordered: true }),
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

test("COMP-ROTA-DISCARD break removal, no-draft protection, and a valid draft discard", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const y = await school(qa.db),
    ctx = { p_school_year_id: y.id };
  const day = new Date(Date.parse(y.starts_on) + 14 * 86400000).toISOString().slice(0, 10);
  const breakId = await write(admin, "break_week_add", {
    ...ctx,
    p_week_start: day,
    p_label: "QA szünet",
  });
  const b = {
    p_break_week_id: breakId,
    p_expected_version: await rowVersion(qa.db, "break_weeks", breakId),
  };
  expect((await operation(parent, "break_week_remove", b)).state).not.toBe("success");
  await write(admin, "break_week_remove", b);
  expect(
    (await one(qa.db, "select count(*)::int as n from break_weeks where id=$1", [breakId])).n,
  ).toBe(0);
  const draft = await write(admin, "rota_plan_make", ctx);
  const current = await version(qa.db, "rota_plans", draft);
  const args = { p_plan_id: draft, p_expected_version: current, p_changed_weeks: 0 };
  expect((await operation(parent, "rota_plan_discard", args)).state).not.toBe("success");
  expect(
    (await operation(admin, "rota_plan_discard", { ...args, p_expected_version: current - 1 }))
      .state,
  ).not.toBe("success");
  await write(admin, "rota_plan_discard", args);
  expect(
    (await one(qa.db, "select count(*)::int as n from rota_plans where id=$1", [draft])).n,
  ).toBe(0);
});

test("COMP-ROTA-STANDING leaving and new families switch eligibility across the stored changeover day", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin");
  const y = await school(qa.db);
  const leaving = await familyFixture(qa.db),
    incoming = await familyFixture(qa.db);
  for (const [f, state] of [
    [leaving, "leaving"],
    [incoming, "new"],
  ] as const) {
    await write(admin, "family_standing_set", {
      p_family_id: f.family,
      p_school_year_id: y.id,
      p_standing: state,
      p_expected_version: 0,
    });
  }
  for (const [offset, valid, invalid] of [
    [-1, leaving, incoming],
    [0, incoming, leaving],
    [1, incoming, leaving],
  ] as const) {
    const t = await dutyFixture(qa.db);
    await qa.db.query(
      `update tasks set starts_at=(($2::date+$3::int)::timestamp + interval '12 hours') at time zone 'Europe/Budapest',
    ends_at=(($2::date+$3::int)::timestamp + interval '13 hours') at time zone 'Europe/Budapest' where id=$1`,
      [t.id, y.changeover_date, offset],
    );
    const v = await version(qa.db, "tasks", t.id);
    expect(
      (
        await operation(admin, "assignment_assign", {
          p_task_id: t.id,
          p_family_id: invalid.family,
          p_expected_version: v,
        })
      ).state,
    ).not.toBe("success");
    await write(admin, "assignment_assign", {
      p_task_id: t.id,
      p_family_id: valid.family,
      p_expected_version: v,
    });
    expect(await places(qa.db, t.id)).toMatchObject([
      { family_id: valid.family, status: "active" },
    ]);
  }
});

test("COMP-ROTA-ANIMAL slot release before and inside the 24-hour window", async ({ qa }) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    outsider = await qa.as("parent-2");
  const y = await school(qa.db),
    ctx = { p_school_year_id: y.id };
  await write(admin, "animal_calendar_save", {
    ...ctx,
    p_morning_start: "07:00",
    p_afternoon_start: "16:00",
    p_care_group_id: null,
    p_expected_version: 0,
  });
  await write(admin, "animal_slots_create", ctx);
  const opts = (
    await qa.db.query(
      `select t.id from animal_slots s join animal_calendars c on c.id=s.calendar_id join tasks t on t.id=s.duty_id
    where c.school_year_id=$1 and t.starts_at>now()+interval '3 days' order by t.starts_at limit 2`,
      [y.id],
    )
  ).rows;
  expect(opts).toHaveLength(2);
  for (const [index, hours] of [23, 25].entries()) {
    const id = opts[index]!.id;
    const place = await write(parent, "duty_sign_up", {
      p_task_id: id,
      p_expected_version: await version(qa.db, "tasks", id),
    });
    await qa.db.query(
      "update tasks set starts_at=now()+make_interval(hours=>$2),ends_at=now()+make_interval(hours=>$2)+interval '20 minutes' where id=$1",
      [id, hours],
    );
    const a = await one(qa.db, "select id,version from assignments where id=$1", [place]);
    const args = { p_place_id: a.id, p_expected_version: a.version };
    expect((await operation(outsider, "slot_give_up", args)).state).not.toBe("success");
    const result = await operation(parent, "slot_give_up", args);
    if (hours > 24) {
      accepted(result);
      expect(await places(qa.db, id)).toHaveLength(0);
    } else {
      expect(result.state).not.toBe("success");
      expect(await places(qa.db, id)).toHaveLength(1);
    }
  }
});

test("COMP-RECURRENCE group coordinator skip, deactivate, stale restoration and teacher read", async ({
  qa,
}) => {
  const coord = await qa.as("group-admin-1"),
    parent = await qa.as("parent-2"),
    teacher = await qa.as("teacher-1");
  const own = await member(qa.db, "group-admin-1");
  const group = (
    await one(
      qa.db,
      "select scope_id from app_role_grants where subject_id=$1 and role='group_admin' and revoked_at is null",
      [own.account_id],
    )
  ).scope_id;
  const title = marker();
  const id = await write(coord, "recurring_schedule_save", {
    p_schedule_id: null,
    p_expected_version: null,
    p_title: title,
    p_category: "QA",
    p_owner_kind: "group",
    p_working_group_id: group,
    p_family_id: null,
    p_rota_job: null,
    p_interval_count: 1,
    p_start_date: nearDate(0).slice(0, 10),
    p_season_from: null,
    p_season_to: null,
  });
  const inst = await one(
    qa.db,
    "select id,version from recurring_occurrences where schedule_id=$1 order by due_date limit 1",
    [id],
  );
  expect(await read(teacher, "recurring_list_for_group", { p_group_id: group })).toContain(title);
  const skip = {
    p_occurrence_id: inst.id,
    p_expected_version: inst.version,
    p_reason: "QA ütemezési próba",
  };
  expect((await operation(parent, "recurring_occurrence_skip", skip)).state).not.toBe("success");
  expect((await operation(teacher, "recurring_occurrence_skip", skip)).state).not.toBe("success");
  await write(coord, "recurring_occurrence_skip", skip);
  expect(
    (await one(qa.db, "select status from recurring_occurrences where id=$1", [inst.id])).status,
  ).toBe("skipped");
  const v = await version(qa.db, "recurring_schedules", id);
  await write(coord, "recurring_schedule_set_active", {
    p_schedule_id: id,
    p_expected_version: v,
    p_active: false,
  });
  expect(
    (
      await operation(coord, "recurring_schedule_set_active", {
        p_schedule_id: id,
        p_expected_version: v,
        p_active: true,
      })
    ).state,
  ).not.toBe("success");
  await write(coord, "recurring_schedule_set_active", {
    p_schedule_id: id,
    p_expected_version: await version(qa.db, "recurring_schedules", id),
    p_active: true,
  });
});

test("COMP-EVENT-EDIT attendance edit and informational deadline, scoped bulletin and food changes", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    outsider = await qa.as("parent-2"),
    teacher = await qa.as("teacher-1");
  const privateNote = marker(),
    secondNote = marker(),
    notice = marker();
  const id = await write(admin, "event_save", {
    p_event: eventFields({ signup_deadline: nearDate(3).slice(0, 10) }),
  });
  const signup = await write(parent, "event_signup_add", {
    p_event_id: id,
    p_note: privateNote,
    p_chosen_at: null,
  });
  const update = {
    p_signup_id: signup,
    p_expected_version: await rowVersion(qa.db, "event_signups", signup),
    p_note: secondNote,
    p_chosen_at: null,
  };
  expect((await operation(outsider, "event_signup_change", update)).state).not.toBe("success");
  await write(parent, "event_signup_change", update);
  const record = await read(parent, "event_get", { p_event_id: id });
  expect(record).toContain(secondNote);
  expect(record).not.toContain(privateNote);
  const publicEdit = {
    p_event_id: id,
    p_expected_version: await version(qa.db, "events", id),
    p_notices: [notice],
  };
  expect((await operation(teacher, "event_notices_save", publicEdit)).state).not.toBe("success");
  await write(admin, "event_notices_save", publicEdit);
  expect(await read(teacher, "event_get", { p_event_id: id })).toContain(notice);
  const food = {
    p_category: "bread",
    p_text: marker(),
    p_has_milk: true,
    p_has_egg: false,
    p_has_garlic: true,
  };
  const offer = await write(parent, "food_offer_add", { p_event_id: id, ...food });
  const offerEdit = {
    p_offer_id: offer,
    p_expected_version: await rowVersion(qa.db, "food_offers", offer),
    ...food,
    p_text: marker(),
    p_has_milk: false,
  };
  expect((await operation(outsider, "food_offer_change", offerEdit)).state).not.toBe("success");
  await write(parent, "food_offer_change", offerEdit);
  expect(
    await one(qa.db, "select has_milk,has_egg,has_garlic from food_offers where id=$1", [offer]),
  ).toEqual({ has_milk: false, has_egg: false, has_garlic: true });
  await write(parent, "food_offer_withdraw", {
    p_offer_id: offer,
    p_expected_version: await rowVersion(qa.db, "food_offers", offer),
  });
  // The owner-approved BR108.4 keeps the advertised deadline informational while the event remains open.
  await qa.db.query("update events set signup_deadline=current_date-1 where id=$1", [id]);
  const late = await operation(outsider, "event_signup_add", {
    p_event_id: id,
    p_note: null,
    p_chosen_at: null,
  });
  accepted(late);
  expect(
    (await one(qa.db, "select count(*)::int as n from event_signups where event_id=$1", [id])).n,
  ).toBe(2);
});

test("COMP-TEMPLATE an edited and archived template leaves the adopted checklist independent and can be restored", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const original = marker(),
    editable = marker(),
    name = marker();
  const id = await write(admin, "template_save", { p_template: templateFields(name, original) });
  const ev1 = await write(admin, "event_save", { p_event: eventFields() });
  const ev2 = await write(admin, "event_save", { p_event: eventFields() });
  await write(admin, "checklist_copy_template", { p_event_id: ev1, p_template_id: id });
  await write(admin, "template_save", {
    p_template: {
      ...templateFields(name, editable),
      id,
      expected_version: await rowVersion(qa.db, "checklist_templates", id),
    },
  });
  expect(await read(parent, "checklist_get", { p_event_id: ev1 })).toContain(original);
  expect(await read(parent, "checklist_get", { p_event_id: ev1 })).not.toContain(editable);
  await write(admin, "template_set_removed", {
    p_template_id: id,
    p_removed: true,
    p_expected_version: await rowVersion(qa.db, "checklist_templates", id),
  });
  expect(
    (await operation(admin, "checklist_copy_template", { p_event_id: ev2, p_template_id: id }))
      .state,
  ).not.toBe("success");
  await write(admin, "template_set_removed", {
    p_template_id: id,
    p_removed: false,
    p_expected_version: await rowVersion(qa.db, "checklist_templates", id),
  });
  await write(admin, "checklist_copy_template", { p_event_id: ev2, p_template_id: id });
  expect(await read(parent, "checklist_get", { p_event_id: ev2 })).toContain(editable);
});

for (const lead of ["first", "second"] as const) {
  test(`COMP-BOOK-RACE both borrow requests wait on one book, ${lead} parent reaches it first`, async ({
    qa,
  }, info) => {
    const owner = await qa.as("parent-1"),
      a = await qa.as("parent-2"),
      b = await qa.as("group-admin-1");
    const person = await member(qa.db, "parent-1");
    const firstIdentity = await member(qa.db, lead === "first" ? "parent-2" : "group-admin-1");
    const secondIdentity = await member(qa.db, lead === "first" ? "group-admin-1" : "parent-2");
    const id = await write(owner, "library_book_add", {
      p_title: marker(),
      p_authors: "Fiktív szerző",
      p_description: "QA",
      p_owner_parent_id: person.id,
    });
    const v = await rowVersion(qa.db, "books", id);
    const borrow = (page: Page) =>
      operation(page, "library_book_borrow", {
        p_book_id: id,
        p_expected_version: v,
        p_until: nearDate(14).slice(0, 10),
      });
    const first = lead === "first" ? a : b,
      second = lead === "first" ? b : a;
    const [win, lose] = await bothWaiting(
      qa.db,
      () => qa.db.query("select id from books where id=$1 for update", [id]),
      "%library_book_borrow%",
      () => borrow(first),
      () => borrow(second),
      info,
    );
    accepted(win!);
    expect(lose?.state).not.toBe("success");
    const loan = await one(
      qa.db,
      "select id,version,borrower_parent_id from loans where book_id=$1 and returned_at is null",
      [id],
    );
    expect(loan.borrower_parent_id).toBe(firstIdentity.id);
    const change = {
      p_loan_id: loan.id,
      p_expected_version: loan.version,
      p_until: nearDate(21).slice(0, 10),
    };
    expect((await operation(second, "library_loan_set_until", change)).state).not.toBe("success");
    await write(first, "library_loan_set_until", change);
    const watch = command({ p_book_id: id });
    accepted(await rpc(second, "library_watch_add", watch));
    accepted(await rpc(second, "library_watch_add", watch));
    expect(
      (await one(qa.db, "select count(*)::int as n from return_watches where book_id=$1", [id])).n,
    ).toBe(1);
    await write(owner, "library_book_return", {
      p_book_id: id,
      p_expected_version: await rowVersion(qa.db, "books", id),
    });
    expect(
      (
        await one(
          qa.db,
          "select count(*)::int as n from notifications where target_ref=$1 and parent_id=$2",
          [id, secondIdentity.id],
        )
      ).n,
    ).toBe(1);
  });
}

test("COMP-TODO a future not-before date, postponed filtering, eligibility and completed history", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    outsider = await qa.as("parent-2");
  const memberA = await member(qa.db, "parent-1"),
    topic = marker();
  const id = await write(admin, "todo_task_save", {
    p_task: {
      topic,
      owner_family_id: memberA.family_id,
      priority: 1,
      not_before: nearDate(3).slice(0, 10),
      deadline: nearDate(13).slice(0, 10),
    },
  });
  let v = await version(qa.db, "todo_tasks", id);
  expect(
    (await operation(parent, "todo_task_claim", { p_task_id: id, p_expected_version: v })).state,
  ).not.toBe("success");
  const cmd = {
    p_task_id: id,
    p_status: "postponed",
    p_note: "QA halasztás",
    p_expected_version: v,
  };
  expect((await operation(outsider, "todo_task_update", cmd)).state).not.toBe("success");
  await write(admin, "todo_task_update", cmd);
  expect(
    await read(admin, "todo_list", { p_show_hidden: true, p_status: "postponed", p_priority: 1 }),
  ).toContain(topic);
  expect(
    await read(admin, "todo_list", { p_show_hidden: true, p_status: "done", p_priority: 1 }),
  ).not.toContain(topic);
  v = await version(qa.db, "todo_tasks", id);
  await write(admin, "todo_task_update", {
    ...cmd,
    p_status: "open",
    p_note: null,
    p_expected_version: v,
  });
  await qa.db.query("update todo_tasks set not_before=current_date-1 where id=$1", [id]);
  await write(parent, "todo_task_claim", {
    p_task_id: id,
    p_expected_version: await version(qa.db, "todo_tasks", id),
  });
  await write(parent, "todo_task_mark_done", {
    p_task_id: id,
    p_expected_version: await version(qa.db, "todo_tasks", id),
  });
  expect(
    await read(admin, "todo_list", { p_show_hidden: true, p_status: "done", p_priority: 1 }),
  ).toContain(topic);
});

test("COMP-LIFE-HOLD one active hold blocks the eligible finalisation until the super admin releases it", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const f = await familyFixture(qa.db);
  await removeFamily(admin, f.family);
  await qa.db.query("update families set archived_at=now()-interval '31 days' where id=$1", [
    f.family,
  ]);
  const scope = {
    p_target_type: "family",
    p_target_id: f.family,
    p_organization_id: f.org,
    p_reason: "qa-verification",
  };
  const before = accepted(await rpc(admin, "lifecycle_candidate", { p_family_id: f.family }));
  expect(before).toBeDefined();
  expect((await operation(parent, "lifecycle_hold_place", scope)).state).not.toBe("success");
  const id = await write(admin, "lifecycle_hold_place", scope);
  const hold = await one(qa.db, "select version,released_at from lifecycle_holds where id=$1", [
    id,
  ]);
  expect(hold.released_at).toBeNull();
  const proposed = await rpc(admin, "lifecycle_list");
  expect(JSON.stringify(proposed)).toMatch(/hold/);
  await admin.goto("/admin/adatvedelem");
  await expect(admin.getByTestId(`admin-lifecycle-confirm-${f.family}`)).toHaveCount(0);
  expect(
    (
      await operation(parent, "lifecycle_hold_release", {
        p_hold_id: id,
        p_expected_version: hold.version,
      })
    ).state,
  ).not.toBe("success");
  await write(admin, "lifecycle_hold_release", { p_hold_id: id, p_expected_version: hold.version });
  await admin.reload();
  await expect(admin.getByTestId(`admin-lifecycle-confirm-${f.family}`)).toBeVisible();
});

test("COMP-LIFE-30 family restore works within thirty days and refuses an older archive", async ({
  qa,
}, info) => {
  const admin = await qa.as("super-admin"),
    observations = [];
  for (const hours of [719, 721]) {
    const f = await familyFixture(qa.db);
    await removeFamily(admin, f.family);
    await qa.db.query(
      "update families set archived_at=now()-make_interval(hours=>$2) where id=$1",
      [f.family, hours],
    );
    await admin.goto(`/admin/archivum/${f.family}`);
    await expect(admin.getByRole("heading", { name: f.name, exact: true })).toBeVisible();
    const button = admin.getByTestId("admin-record-restore-form-submit-button");
    const available = await button.isVisible();
    const result = await operation(admin, "family_restore", {
      p_family_id: f.family,
      p_expected_version: await version(qa.db, "families", f.family),
    });
    const state = (await one(qa.db, "select status from families where id=$1", [f.family])).status;
    observations.push({
      archivedHours: hours,
      restoreButtonVisible: available,
      commandState: result.state,
      persistedFamilyStatus: state,
    });
    if (hours < 720) {
      expect.soft(available).toBe(true);
      accepted(result);
    } else {
      expect
        .soft(available, "Withdraw the restore action outside the owner's 30-day window")
        .toBe(false);
      expect
        .soft(result.state, "Refuse the same action at the signed-in application command boundary")
        .not.toBe("success");
    }
    expect.soft(state).toBe(hours < 720 ? "active" : "archived");
  }
  await info.attach("family-restore-window", {
    body: JSON.stringify(observations),
    contentType: "application/json",
  });
});

for (const job of ["indoor_cleaning", "front_garden"] as const) {
  for (const action of ["swap", "reassign", "cancel"] as const) {
    for (const lead of ["pick", "action"] as const) {
      test(`COMP-PICK-RACE ${job}, ${action}, ${lead} reaches the shared slot first`, async ({
        qa,
      }, info) => {
        const admin = await qa.as("super-admin"),
          holder = await qa.as("parent-1"),
          partner = await qa.as("parent-2");
        const a = await member(qa.db, "parent-1"),
          b = await member(qa.db, "parent-2");
        const weekendFamily = await familyFixture(qa.db);
        const y = await school(qa.db);
        const org = weekendFamily.org;
        const adminId = await one(
          qa.db,
          "select subject_id from app_role_grants where role='super_admin' and revoked_at is null order by granted_at limit 1",
        );
        const plan = await one(
          qa.db,
          "insert into rota_plans(organization_id,school_year_id,status,published_at,published_by) values ($1,$2,'published',now(),$3) returning id",
          [org, y.id, adminId.subject_id],
        );
        const insertWeek = async (j: string, f: string) =>
          one(
            qa.db,
            `insert into rota_weeks(organization_id,plan_id,job,week_start,family_id)
          values ($1,$2,$3,date_trunc('week',now())::date+21,$4) returning id`,
            [org, plan.id, j, f],
          );
        const week = await insertWeek(job, a.family_id);
        const weekend = await insertWeek("weekend_animal_care", weekendFamily.family);
        const slot = await one(
          qa.db,
          "insert into weekend_slots(organization_id,weekend_week_id,slot) values ($1,$2,'saturday_opening') returning id",
          [org, weekend.id],
        );
        const task = await dutyFixture(qa.db, {
          family: a.family_id,
          capacity: 1,
          minutes: 22 * 1440,
        });
        const opening = await dutyFixture(qa.db, {
          family: weekendFamily.family,
          capacity: 1,
          minutes: 26 * 1440,
        });
        await qa.db.query("update tasks set origin_kind='rota_week', origin_id=$1 where id=$2", [
          week.id,
          task.id,
        ]);
        await qa.db.query("update tasks set origin_kind='weekend_slot', origin_id=$1 where id=$2", [
          slot.id,
          opening.id,
        ]);
        await qa.db.query("update assignments set source='rota_publish' where task_id in ($1,$2)", [
          task.id,
          opening.id,
        ]);
        const starting = await one(qa.db, "select id,version from assignments where task_id=$1", [
          task.id,
        ]);
        const openingPlace = await one(qa.db, "select version from assignments where task_id=$1", [
          opening.id,
        ]);
        const pick = () =>
          operation(holder, "weekend_pick_set", {
            p_rota_week_id: week.id,
            p_slot: "saturday_opening",
            p_expected_version: openingPlace.version,
          });
        const nextFamily = action === "cancel" ? null : b.family_id;
        let change: () => ReturnType<typeof operation>, actionFunction: string;
        if (action === "swap") {
          const other = await dutyFixture(qa.db, {
            family: b.family_id,
            capacity: 1,
            minutes: 27 * 1440,
          });
          const target = await one(qa.db, "select id,version from assignments where task_id=$1", [
            other.id,
          ]);
          const request = await write(holder, "swap_request", {
            p_assignment_id: starting.id,
            p_expected_version: starting.version,
            p_target_assignment_id: target.id,
            p_target_version: target.version,
            p_reason: "QA",
          });
          const v = await version(qa.db, "change_requests", request);
          actionFunction = "swap_respond";
          change = () =>
            operation(partner, actionFunction, {
              p_request_id: request,
              p_accept: true,
              p_expected_version: v,
            });
        } else if (action === "reassign") {
          actionFunction = "duty_reassign";
          change = () =>
            operation(admin, actionFunction, {
              p_duty_id: task.id,
              p_expected_version: starting.version,
              p_family_id: b.family_id,
            });
        } else {
          const request = await write(holder, "cancellation_request", {
            p_assignment_id: starting.id,
            p_expected_version: starting.version,
            p_reason: "QA",
          });
          const v = await version(qa.db, "change_requests", request);
          actionFunction = "cancellation_decide";
          change = () =>
            operation(admin, actionFunction, {
              p_request_id: request,
              p_approve: true,
              p_expected_version: v,
            });
        }
        const lock = () => qa.db.query("select id from tasks where id=$1 for update", [opening.id]);
        const outcomes = await bothWaiting(
          qa.db,
          lock,
          `%(weekend_pick_set|${actionFunction})%`,
          lead === "pick" ? pick : change,
          lead === "pick" ? change : pick,
          info,
        );
        const [picked, moved] = lead === "pick" ? outcomes : [outcomes[1], outcomes[0]];
        accepted(moved!);
        if (lead === "pick") accepted(picked!);
        else expect(picked?.state).not.toBe("success");
        expect(
          (await one(qa.db, "select family_id from rota_weeks where id=$1", [week.id])).family_id,
        ).toBe(nextFamily);
        const expectedSlot = lead === "pick" && nextFamily ? nextFamily : weekendFamily.family;
        expect(await places(qa.db, opening.id)).toMatchObject([
          { family_id: expectedSlot, status: "active" },
        ]);
        const picks = await one(
          qa.db,
          "select count(*)::int as n from weekend_picks where rota_week_id=$1",
          [week.id],
        );
        expect(picks.n).toBe(lead === "pick" && nextFamily ? 1 : 0);
      });
    }
  }
}

for (const leader of ["parent-1", "parent-2"] as const) {
  test(`COMP-CHECKLIST-RACE two eligible helpers try to finish, ${leader} arrives first`, async ({
    qa,
  }, info) => {
    const admin = await qa.as("super-admin"),
      first = await qa.as(leader),
      second = await qa.as(leader === "parent-1" ? "parent-2" : "parent-1");
    const id = await write(admin, "event_save", { p_event: eventFields() });
    const template = await write(admin, "template_save", { p_template: templateFields() });
    await write(admin, "checklist_copy_template", { p_template_id: template, p_event_id: id });
    const row = await one(qa.db, "select id from event_checklist_tasks where event_id=$1", [id]);
    for (const parent of [first, second])
      await write(parent, "checklist_claim", {
        p_task_id: row.id,
        p_note: null,
        p_chosen_at: null,
      });
    const v = await rowVersion(qa.db, "event_checklist_tasks", row.id);
    const finish = (p: Page) =>
      operation(p, "checklist_task_mark_done", { p_task_id: row.id, p_expected_version: v });
    const [win, lose] = await bothWaiting(
      qa.db,
      () => qa.db.query("select id from events where id=$1 for update", [id]),
      "%checklist_task_mark_done%",
      () => finish(first),
      () => finish(second),
      info,
    );
    accepted(win!);
    expect(lose?.state).not.toBe("success");
    const record = await one(
      qa.db,
      "select done_by_parent_id,done_at is not null as done from event_checklist_tasks where id=$1",
      [row.id],
    );
    expect(record).toEqual({ done_by_parent_id: (await member(qa.db, leader)).id, done: true });
  });
}
