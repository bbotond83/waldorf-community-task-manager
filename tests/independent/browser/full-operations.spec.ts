import { expect, type Page } from "@playwright/test";
import { accepted, command, nearDate, rpc, test, version } from "../support/full-target.ts";
import {
  acceptInvitation,
  dutyFixture,
  familyFixture,
  groups,
  marker,
  member,
  one,
  placeFixture,
  places,
  sendInvitation,
} from "../support/pilot-fixtures.ts";

async function year(db: Parameters<typeof one>[0], full = false) {
  return one(
    db,
    `insert into school_years(organization_id,name,starts_on,ends_on,changeover_date)
    select id,$1,date_trunc('week', current_date)::date, current_date+$2::int,current_date+$2::int
    from organizations returning id, starts_on::text, ends_on::text`,
    [marker(), full ? 300 : 36],
  );
}

test("FULL-B01 FULL-B03 ordinary task create, stale edit, access and family task list", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const [group] = await groups(qa.db);
  const title = marker();
  const task = {
    group_id: group!.id,
    title,
    capacity: 2,
    starts_at: nearDate(8),
    ends_at: nearDate(8.15),
    location: "QA terem",
    status: "open",
  };
  expect((await rpc(parent, "task_save", command({ p_task: task }))).state).not.toBe("success");
  expect(
    (await rpc(admin, "task_save", command({ p_task: { ...task, capacity: 0 } }))).state,
  ).not.toBe("success");
  const id = accepted(await rpc(admin, "task_save", command({ p_task: task }))).reference!;
  const v = await version(qa.db, "tasks", id);
  const payload = (location: string) =>
    command({ p_task: { ...task, id, expected_version: v, location } });
  accepted(await rpc(admin, "task_save", payload("QA kert")));
  expect((await rpc(admin, "task_save", payload("QA stale"))).state).not.toBe("success");
  const person = await member(qa.db, "parent-1");
  accepted(
    await rpc(
      admin,
      "assignment_assign",
      command({
        p_task_id: id,
        p_family_id: person.family_id,
        p_expected_version: await version(qa.db, "tasks", id),
      }),
    ),
  );
  await parent.goto("/szulo/feladataim");
  await expect(parent.getByText(title, { exact: true }).first()).toBeVisible();
  expect((await one(qa.db, "select location from tasks where id=$1", [id])).location).toBe(
    "QA kert",
  );
});

test("FULL-B04 FULL-B05 family standing, break and yearly draft-to-publication", async ({ qa }) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    teacher = await qa.as("teacher-1");
  const school = await year(qa.db, true);
  const f = await familyFixture(qa.db);
  const calendar = { p_school_year_id: school.id };
  expect((await rpc(parent, "school_calendar_get", calendar)).state).toBe("denied");
  accepted(await rpc(admin, "school_calendar_get", calendar));
  const day = new Date(Date.parse(school.starts_on) + 14 * 86400000).toISOString().slice(0, 10);
  const onBreak = { ...calendar, p_week_start: day, p_label: "QA szünet" };
  const b = accepted(await rpc(admin, "break_week_add", command(onBreak))).reference!;
  expect((await rpc(admin, "break_week_add", command(onBreak))).state).not.toBe("success");
  const standing = {
    ...calendar,
    p_family_id: f.family,
    p_expected_version: 0,
    p_standing: "leaving",
  };
  accepted(await rpc(admin, "family_standing_set", command(standing)));
  expect(
    (
      await one(
        qa.db,
        "select standing from family_year_standings where family_id=$1 and school_year_id=$2",
        [f.family, school.id],
      )
    ).standing,
  ).toBe("leaving");
  const plan = accepted(await rpc(admin, "rota_plan_make", command(calendar))).reference!;
  expect((await one(qa.db, "select status from rota_plans where id=$1", [plan])).status).toBe(
    "draft",
  );
  for (const actor of [parent, teacher])
    expect(JSON.stringify(await rpc(actor, "rota_week_duties", calendar))).not.toContain(plan);
  accepted(
    await rpc(
      admin,
      "rota_plan_publish",
      command({ p_plan_id: plan, p_expected_version: await version(qa.db, "rota_plans", plan) }),
    ),
  );
  expect((await one(qa.db, "select status from rota_plans where id=$1", [plan])).status).toBe(
    "published",
  );
  const breakRows = await one(
    qa.db,
    "select count(*)::int as n from rota_weeks where plan_id=$1 and week_start=(select week_start from break_weeks where id=$2) and job in ('indoor_cleaning','water_carrying') and family_id is not null",
    [plan, b],
  );
  expect(breakRows.n).toBe(0);
});

test("FULL-B06 weekend pick creates a single linked pick for its published-week family", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    outsider = await qa.as("parent-2");
  const school = await year(qa.db);
  const person = await member(qa.db, "parent-1");
  const plan = accepted(
    await rpc(admin, "rota_plan_make", command({ p_school_year_id: school.id })),
  ).reference!;
  const week = await one(
    qa.db,
    "select id,version,family_id from rota_weeks where plan_id=$1 and job in ('indoor_cleaning','front_garden') and week_start>current_date order by week_start,id limit 1",
    [plan],
  );
  if (week.family_id !== person.family_id)
    accepted(
      await rpc(
        admin,
        "rota_week_set",
        command({
          p_week_id: week.id,
          p_family_id: person.family_id,
          p_expected_version: week.version,
        }),
      ),
    );
  const weekend = await one(
    qa.db,
    `select w.id,w.version,w.family_id from rota_weeks w
    join rota_weeks p on p.plan_id=w.plan_id and p.week_start=w.week_start
    where p.id=$1 and w.job='weekend_animal_care'`,
    [week.id],
  );
  if (!weekend.family_id || weekend.family_id === person.family_id) {
    const other = await member(qa.db, "parent-2");
    accepted(
      await rpc(
        admin,
        "rota_week_set",
        command({
          p_week_id: weekend.id,
          p_family_id: other.family_id,
          p_expected_version: weekend.version,
        }),
      ),
    );
  }
  accepted(
    await rpc(
      admin,
      "rota_plan_publish",
      command({ p_plan_id: plan, p_expected_version: await version(qa.db, "rota_plans", plan) }),
    ),
  );
  const place = await one(
    qa.db,
    `select a.version from weekend_slots s join tasks t on t.origin_id=s.id and t.origin_kind='weekend_slot'
    join assignments a on a.task_id=t.id and a.status<>'removed'
    where s.weekend_week_id=$1 and s.slot='saturday_opening'`,
    [weekend.id],
  );
  const args = {
    p_rota_week_id: week.id,
    p_slot: "saturday_opening",
    p_expected_version: place.version,
  };
  expect((await rpc(outsider, "weekend_pick_set", command(args))).state).not.toBe("success");
  accepted(await rpc(parent, "weekend_pick_set", command(args)));
  expect(
    (
      await one(qa.db, "select count(*)::int as n from weekend_picks where rota_week_id=$1", [
        week.id,
      ])
    ).n,
  ).toBe(1);
});

test("FULL-B07 daily animal-care slots show to teacher and only a parent can claim", async ({
  qa,
}) => {
  const admin = await qa.as("super-admin"),
    teacher = await qa.as("teacher-1"),
    parent = await qa.as("parent-1");
  const school = await year(qa.db);
  const scope = { p_school_year_id: school.id };
  accepted(
    await rpc(
      admin,
      "animal_calendar_save",
      command({
        ...scope,
        p_morning_start: "07:00",
        p_afternoon_start: "16:00",
        p_care_group_id: null,
        p_expected_version: 0,
      }),
    ),
  );
  accepted(await rpc(admin, "animal_slots_create", command(scope)));
  const slot = await one(
    qa.db,
    "select s.duty_id from animal_slots s join animal_calendars c on c.id=s.calendar_id where c.school_year_id=$1 and slot_date>=current_date+3 order by slot_date,part limit 1",
    [school.id],
  );
  expect(
    JSON.stringify(
      accepted(
        await rpc(teacher, "animal_slots_list", {
          ...scope,
          p_from_date: nearDate(3).slice(0, 10),
          p_weeks: 2,
        }),
      ),
    ),
  ).toContain(slot.duty_id);
  const args = {
    p_task_id: slot.duty_id,
    p_expected_version: await version(qa.db, "tasks", slot.duty_id),
  };
  expect((await rpc(teacher, "duty_sign_up", command(args))).state).not.toBe("success");
  accepted(await rpc(parent, "duty_sign_up", command(args)));
  const place = await one(
    qa.db,
    "select id,version from assignments where task_id=$1 and status='active'",
    [slot.duty_id],
  );
  const release = { p_place_id: place.id, p_expected_version: place.version };
  expect((await rpc(teacher, "slot_give_up", command(release))).state).not.toBe("success");
  accepted(await rpc(parent, "slot_give_up", command(release)));
  expect(await places(qa.db, slot.duty_id)).toHaveLength(0);
});

test("FULL-B08 recurring family duty completion, undo and stale mutation", async ({ qa }) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1"),
    outsider = await qa.as("parent-2");
  const person = await member(qa.db, "parent-1");
  const title = marker();
  const id = accepted(
    await rpc(
      admin,
      "recurring_schedule_save",
      command({
        p_schedule_id: null,
        p_expected_version: null,
        p_title: title,
        p_category: "QA",
        p_owner_kind: "family",
        p_working_group_id: null,
        p_family_id: person.family_id,
        p_rota_job: null,
        p_interval_count: 1,
        p_start_date: nearDate(0).slice(0, 10),
        p_season_from: null,
        p_season_to: null,
      }),
    ),
  ).reference!;
  const item = await one(
    qa.db,
    "select id,version from recurring_occurrences where schedule_id=$1 order by due_date limit 1",
    [id],
  );
  const done = (p: Page, expected: number) =>
    rpc(
      p,
      "recurring_occurrence_mark_done",
      command({ p_occurrence_id: item.id, p_expected_version: expected }),
    );
  expect((await done(outsider, item.version)).state).not.toBe("success");
  accepted(await done(parent, item.version));
  expect(
    await one(qa.db, "select status,done_by_parent_id from recurring_occurrences where id=$1", [
      item.id,
    ]),
  ).toMatchObject({ status: "done", done_by_parent_id: person.id });
  expect((await done(parent, item.version)).state).not.toBe("success");
  accepted(
    await rpc(
      parent,
      "recurring_occurrence_undo_done",
      command({
        p_occurrence_id: item.id,
        p_expected_version: await version(qa.db, "recurring_occurrences", item.id),
      }),
    ),
  );
});

test("FULL-B09 editable information, anchored section, and hidden entry", async ({ qa }) => {
  const admin = await qa.as("super-admin"),
    parent = await qa.as("parent-1");
  const title = marker();
  const fields = {
    p_title: title,
    p_body: "QA tájékoztató",
    p_owning_group_name: null,
    p_season_months: [],
    p_position: 91,
  };
  expect((await rpc(parent, "info_section_create", command(fields))).state).not.toBe("success");
  const id = accepted(await rpc(admin, "info_section_create", command(fields))).reference!;
  const item = await one(qa.db, "select key,version from info_sections where id=$1", [id]);
  await parent.goto(`/informacio#${item.key}`);
  await expect(parent.getByTestId(`info-section-${item.key}`)).toHaveAttribute("open", "");
  await expect(parent.getByText("QA tájékoztató")).toBeVisible();
  accepted(
    await rpc(
      admin,
      "info_section_set_hidden",
      command({ p_section_id: id, p_hidden: true, p_expected_version: item.version }),
    ),
  );
  await parent.reload();
  await expect(parent.getByTestId(`info-section-${item.key}`)).toHaveCount(0);
});

test("W1-10 FULL-B10 swap preserves places until agreement and administrative reversal restores both", async ({
  qa,
}) => {
  const left = await qa.as("parent-1"),
    right = await qa.as("parent-2"),
    third = await qa.as(),
    admin = await qa.as("super-admin");
  const a = await member(qa.db, "parent-1"),
    b = await member(qa.db, "parent-2");
  const first = await dutyFixture(qa.db, { minutes: 7000 }),
    second = await dutyFixture(qa.db, { minutes: 8500 });
  const fresh = (await familyFixture(qa.db)).parents[0]!;
  const thirdFamily = (await one(qa.db, "select family_id from parents where id=$1", [fresh.id]))
    .family_id;
  await acceptInvitation(third, await sendInvitation(admin, thirdFamily, fresh), fresh);
  const from = await placeFixture(qa.db, first, a.family_id),
    to = await placeFixture(qa.db, second, b.family_id);
  const note = marker();
  const create = command({
    p_assignment_id: from,
    p_expected_version: 1,
    p_target_assignment_id: to,
    p_target_version: 1,
    p_reason: note,
  });
  const id = accepted(await rpc(left, "swap_request", create)).reference!;
  expect((await places(qa.db, first.id))[0]?.family_id).toBe(a.family_id);
  expect((await places(qa.db, second.id))[0]?.family_id).toBe(b.family_id);
  expect(JSON.stringify(await rpc(right, "swap_incoming"))).toContain(note);
  expect(JSON.stringify(await rpc(third, "swap_incoming"))).not.toContain(note);
  const response = {
    p_request_id: id,
    p_accept: true,
    p_expected_version: await version(qa.db, "change_requests", id),
  };
  expect((await rpc(third, "swap_respond", command(response))).state).not.toBe("success");
  accepted(await rpc(right, "swap_respond", command(response)));
  expect((await places(qa.db, first.id))[0]?.family_id).toBe(b.family_id);
  expect((await places(qa.db, second.id))[0]?.family_id).toBe(a.family_id);
  const familyAudit = await one(
    qa.db,
    "select count(*)::int as n from audit_events where target_id=$1 and action like 'swap.%' and outcome='success'",
    [id],
  );
  expect(familyAudit.n).toBe(0);
  accepted(
    await rpc(
      admin,
      "swap_reverse",
      command({
        p_request_id: id,
        p_expected_version: await version(qa.db, "change_requests", id),
      }),
    ),
  );
  expect((await places(qa.db, first.id))[0]?.family_id).toBe(a.family_id);
  expect((await places(qa.db, second.id))[0]?.family_id).toBe(b.family_id);
});

test("FULL-D07 retired upload URL and call-to-action stay unavailable across signed-in roles", async ({
  qa,
}) => {
  for (const role of ["super-admin", "group-admin-1", "teacher-1", "parent-1"]) {
    const page = await qa.as(role);
    const response = await page.goto("/admin/import");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("button", { name: /feltölt|importál/i })).toHaveCount(0);
  }
});

test("W1-11 W1-12 invalid target, withdrawal-first and reassignment-first preserve assignment ownership", async ({
  qa,
}) => {
  const left = await qa.as("parent-1"),
    right = await qa.as("parent-2"),
    admin = await qa.as("super-admin");
  const a = await member(qa.db, "parent-1"),
    b = await member(qa.db, "parent-2");
  const outsider = await familyFixture(qa.db);
  for (const lead of ["withdraw", "reassign"] as const) {
    const first = await dutyFixture(qa.db, { minutes: 9900 }),
      second = await dutyFixture(qa.db, { minutes: 11600 });
    const from = await placeFixture(qa.db, first, a.family_id),
      to = await placeFixture(qa.db, second, b.family_id);
    const shape = {
      p_assignment_id: from,
      p_expected_version: 1,
      p_target_assignment_id: to,
      p_target_version: 1,
      p_reason: null,
    };
    const invalid = await rpc(left, "swap_request", command({ ...shape, p_target_version: 0 }));
    expect(invalid.state).not.toBe("success");
    const id = accepted(await rpc(left, "swap_request", command(shape))).reference!;
    const expected = await version(qa.db, "change_requests", id);
    if (lead === "withdraw") {
      accepted(await rpc(left, "swap_withdraw", command({ p_request_id: id })));
    } else {
      accepted(
        await rpc(
          admin,
          "duty_reassign",
          command({
            p_duty_id: first.id,
            p_expected_version: (
              await one(qa.db, "select version from assignments where id=$1", [from])
            ).version,
            p_family_id: outsider.family,
          }),
        ),
      );
    }
    const late = await rpc(
      right,
      "swap_respond",
      command({ p_request_id: id, p_accept: true, p_expected_version: expected }),
    );
    expect(late.state).not.toBe("success");
    const firstAfter = await places(qa.db, first.id),
      secondAfter = await places(qa.db, second.id);
    expect(firstAfter).toHaveLength(1);
    expect(secondAfter).toHaveLength(1);
    expect(firstAfter[0]!.family_id).toBe(lead === "withdraw" ? a.family_id : outsider.family);
    expect(secondAfter[0]).toMatchObject({ family_id: b.family_id, status: "active" });
  }
});
