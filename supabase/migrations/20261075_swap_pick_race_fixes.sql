-- U7 repair (Step 25, owner request 2026-11-28): three defects found by the two-at-once tests of Step 24.
--   1. weekend_pick_set tested the family's ownership of the week only before the locks, so after a swap accepted at
--      the same moment the former family could still change the new family's pick. weekend_pick_step now tests the
--      ownership again after its locks.
--   2. weekend_pick_step locked the rota week and pick rows before the duty and place rows, while the swap and duty
--      change commands lock duties and places first: they could deadlock. One order now holds for both (BR77.1,
--      NFR5.5): the weekend's slot duties ascending, their places ascending, then the rota week and pick rows. So that
--      no slot can be missed, a command on a picking week now locks every slot of that weekend, not only the slot that
--      was picked when the command started.
--   3. Owner decision of 2026-11-28 (exception to BR71.5): when a place already belongs to an open request, the later
--      swap or cancellation request gets REQUEST_DUPLICATE, also when its screen versions are old by then. An old
--      version with no open request on either place still gets REQUEST_VERSION_STALE.
-- Every function keeps its name, parameters and grants. Forward-only: earlier files are not edited.
begin;

-- The places of the weekend slots that a change to these rota-week places can reach through C11: every slot place of the
-- weekend of each picking week (indoor cleaning or front garden). The set does not depend on the pick, which another
-- command can make or move until the locks are held. A command locks them together with its own places (BR77.1).
create or replace function dutychanges_pick_places(p_places uuid[]) returns uuid[]
language sql stable security definer set search_path from current
as $$
  select coalesce(array_agg(distinct sa.id), '{}'::uuid[])
    from assignments a
    join tasks t on t.id = a.task_id and t.origin_kind = 'rota_week'
    join rota_weeks w on w.id = t.origin_id and w.job in ('indoor_cleaning', 'front_garden')
    join rota_weeks ww
      on ww.plan_id = w.plan_id and ww.week_start = w.week_start and ww.job = 'weekend_animal_care'
    join weekend_slots s on s.weekend_week_id = ww.id
    join tasks st on st.origin_kind = 'weekend_slot' and st.origin_id = s.id
    join assignments sa on sa.task_id = st.id and sa.status <> 'removed'
   where a.id = any (p_places)
$$;

-- weekend_pick_step: the body of 20261055 with two changes. The weekend's slot duties and places are locked before the
-- rota week rows (defect 2), and a pick made for the family is refused as denied when the week is no longer that
-- family's once the locks are held (defect 1). The caller still locks the family rows first. The database owner and the
-- service roles act for no family, so the ownership test does not apply to them.
create or replace function weekend_pick_step(
  p_rota_week_id uuid, p_slot text, p_expected_version integer, p_source text, p_now timestamptz
) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_week rota_weeks%rowtype;
  v_plan rota_plans%rowtype;
  v_wend rota_weeks%rowtype;
  v_slot weekend_slots%rowtype;
  v_old_slot weekend_slots%rowtype;
  v_pick weekend_picks%rowtype;
  v_task tasks%rowtype;
  v_old_task tasks%rowtype;
  v_place assignments%rowtype;
  v_old_place assignments%rowtype;
  v_t record;
  v_reason text;
  v_result jsonb;
begin
  select * into v_week from rota_weeks w where w.id = p_rota_week_id;
  if not found then
    perform platform_abort('validation', 'WEEKEND_PICK_NOT_NEEDED');
  end if;
  select * into v_wend from rota_weeks ww
   where ww.plan_id = v_week.plan_id and ww.job = 'weekend_animal_care' and ww.week_start = v_week.week_start;
  -- The fixed lock order (BR77.1): duty rows ascending, then place rows ascending, then the rota week and pick rows.
  perform 1 from tasks t
   where t.origin_kind = 'weekend_slot'
     and t.origin_id in (select s.id from weekend_slots s where s.weekend_week_id = v_wend.id)
   order by t.id for update;
  perform 1 from assignments a
   where a.status <> 'removed'
     and a.task_id in (select t.id from tasks t
                         join weekend_slots s on s.id = t.origin_id
                        where t.origin_kind = 'weekend_slot' and s.weekend_week_id = v_wend.id)
   order by a.id for update;
  perform 1 from rota_weeks w where w.id in (v_week.id, v_wend.id) order by w.id for update;
  select * into v_week from rota_weeks w where w.id = p_rota_week_id;
  if p_source = 'family' and not platform_caller_is_system()
     and v_week.family_id is distinct from directory_actor_family() then
    perform platform_abort('denied', 'authorization_denied');
  end if;
  select * into v_plan from rota_plans p where p.id = v_week.plan_id;
  if v_plan.status <> 'published' or v_week.job not in ('indoor_cleaning', 'front_garden') or v_week.family_id is null
     or v_wend.id is null or v_wend.family_id is null or v_wend.family_id = v_week.family_id then
    perform platform_abort('validation', 'WEEKEND_PICK_NOT_NEEDED');
  end if;
  if p_slot is null or p_slot not in ('saturday_opening', 'saturday_closing', 'sunday_opening', 'sunday_closing',
                                      'shelter_cleaning') then
    perform platform_abort('validation', 'request_invalid');
  end if;
  if p_slot = 'shelter_cleaning' then
    perform platform_abort('validation', 'WEEKEND_SLOT_NOT_PICKABLE');
  end if;
  select * into v_slot from weekend_slots s where s.weekend_week_id = v_wend.id and s.slot = p_slot;
  -- A week that is not owed only because the family may not hold the duty falls through to the eligibility refusal below.
  if not found or (not weekend_pick_owed(v_week.id)
                   and family_hold_reason(v_week.family_id, v_week.week_start) is null) then
    perform platform_abort('validation', 'WEEKEND_PICK_NOT_NEEDED');
  end if;
  select * into v_t from rota_week_times(v_week.week_start);
  if p_now >= v_t.saturday then
    perform platform_abort('conflict', 'WEEKEND_PICK_CLOSED');
  end if;

  select * into v_pick from weekend_picks pk where pk.rota_week_id = v_week.id for update;
  if found and v_pick.weekend_slot_id = v_slot.id then
    return jsonb_build_object('pick_id', v_pick.id, 'duty_id', (select t.id from tasks t
                               where t.origin_kind = 'weekend_slot' and t.origin_id = v_slot.id), 'changed', false);
  end if;
  if found and p_source = 'family' and p_now >= v_t.friday_noon then
    perform platform_abort('conflict', 'WEEKEND_PICK_LOCKED');
  end if;
  v_reason := family_hold_reason(v_week.family_id, v_week.week_start);
  if v_reason is not null then
    perform platform_abort('validation', 'DUTY_INELIGIBLE', jsonb_build_object('reason', v_reason));
  end if;

  select * into v_task from tasks t where t.origin_kind = 'weekend_slot' and t.origin_id = v_slot.id;
  select * into v_place from assignments a where a.task_id = v_task.id and a.status <> 'removed';
  if found and v_pick.id is not null then
    select * into v_old_slot from weekend_slots s where s.id = v_pick.weekend_slot_id;
    select * into v_old_task from tasks t where t.origin_kind = 'weekend_slot' and t.origin_id = v_old_slot.id;
    select * into v_old_place from assignments a where a.task_id = v_old_task.id and a.status <> 'removed';
    perform place_lock(array[v_old_place.id, v_place.id]);
  else
    perform place_lock(array[v_place.id]);
  end if;
  select * into v_place from assignments a where a.id = v_place.id;
  if v_place.family_id is distinct from v_wend.family_id or p_expected_version is null
     or v_place.version <> p_expected_version then
    perform platform_abort('conflict', 'WEEKEND_SLOT_TAKEN');
  end if;

  -- Give the old slot back, then take the new one: two moves of one family's places in one transaction.
  if v_pick.id is not null then
    select * into v_old_place from assignments a where a.id = v_old_place.id;
    v_result := place_reassign(v_old_place.id, v_old_place.version, v_wend.family_id);
    update assignments set source = 'rota_publish' where id = v_old_place.id;
  end if;
  v_result := place_reassign(v_place.id, v_place.version, v_week.family_id);
  update assignments set source = 'weekend_pick' where id = v_place.id;
  if v_pick.id is null then
    insert into weekend_picks (organization_id, rota_week_id, weekend_slot_id, source, picked_at)
    values (v_week.organization_id, v_week.id, v_slot.id,
            case p_source when 'administrator' then 'administrator' else 'family' end, p_now)
    returning * into v_pick;
  else
    update weekend_picks
       set weekend_slot_id = v_slot.id,
           source = case p_source when 'administrator' then 'administrator' else 'family' end,
           picked_at = p_now
     where id = v_pick.id
    returning * into v_pick;
  end if;
  return jsonb_build_object('pick_id', v_pick.id, 'duty_id', v_task.id, 'changed', true);
end $$;

-- swap_request: the body of 20261059 with one change: an open request on either place is told before an old version
-- (owner decision of 2026-11-28, BR71.5 exception).
create or replace function swap_request(
  p_idempotency_key text, p_assignment_id uuid, p_expected_version integer,
  p_target_assignment_id uuid, p_target_version integer, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'swap.request';
  v_family uuid;
  v_org uuid;
  v_parent uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_out jsonb;
  v_src assignments%rowtype;
  v_tgt assignments%rowtype;
  v_reason text;
  v_id uuid;
  v_src_version integer;
  v_tgt_version integer;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', p_assignment_id::text, p_expected_version::text,
    p_target_assignment_id::text, p_target_version::text, p_reason), 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  begin
    v_family := directory_actor_family();
    if v_family is null then
      perform platform_abort('denied', 'no_family');
    end if;
    if p_assignment_id is null or p_target_assignment_id is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    -- A place that is not the family's and a place that does not exist answer alike (NFR3.2).
    if not exists (select 1 from assignments a where a.id = p_assignment_id and a.family_id = v_family) then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if p_expected_version is null then
      perform platform_field_invalid('expected_version');
    end if;
    if p_target_version is null then
      perform platform_field_invalid('target_version');
    end if;
    v_reason := nullif(btrim(coalesce(p_reason, '')), '');
    if char_length(v_reason) > 500 then
      perform platform_field_invalid('reason');
    end if;
    select f.organization_id into v_org from families f where f.id = v_family;
    select p.id into v_parent from parents p
     where p.account_id = auth.uid() and p.family_id = v_family and p.status = 'active';
    if p_assignment_id = p_target_assignment_id
       or not exists (select 1 from assignments a where a.id = p_target_assignment_id and a.organization_id = v_org) then
      perform platform_abort('validation', 'assignment_not_found');
    end if;

    perform dutychanges_lock('{}'::uuid[], array[p_assignment_id, p_target_assignment_id]);
    select * into v_src from assignments where id = p_assignment_id;
    select * into v_tgt from assignments where id = p_target_assignment_id;
    if v_src.family_id <> v_family then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if v_tgt.family_id = v_family then
      perform platform_abort('conflict', 'DUTY_ALREADY_ASSIGNED');
    end if;
    if v_src.status in ('swap_pending', 'cancellation_pending') or v_tgt.status in ('swap_pending', 'cancellation_pending') then
      perform platform_abort('conflict', 'REQUEST_DUPLICATE');
    end if;
    if v_src.version <> p_expected_version or v_tgt.version <> p_target_version then
      perform platform_abort('invalidated', 'REQUEST_VERSION_STALE');
    end if;
    if v_src.status <> 'active' or v_tgt.status <> 'active' then
      perform platform_abort('conflict', 'REQUEST_CONFLICT');
    end if;
    perform dutychanges_swap_check(v_src.id, v_tgt.id);

    update assignments set status = 'swap_pending' where id in (v_src.id, v_tgt.id);
    select a.version into v_src_version from assignments a where a.id = v_src.id;
    select a.version into v_tgt_version from assignments a where a.id = v_tgt.id;
    insert into change_requests (organization_id, assignment_id, target_assignment_id, kind, requested_by_parent_id,
                                 source_task_id, source_assignment_version, target_task_id, target_assignment_version,
                                 reason, source_confirmed, target_confirmed, source_family_id, target_family_id)
    values (v_org, v_src.id, v_tgt.id, 'swap', v_parent, v_src.task_id, v_src_version, v_tgt.task_id, v_tgt_version,
            v_reason, true, false, v_src.family_id, v_tgt.family_id)
    returning id into v_id;
    perform dutychanges_notify(v_tgt.family_id, 'swap_requested', v_id);

    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_id);
    return platform_result('success', v_id, null) || jsonb_build_object('assignment_version', v_src_version);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    v_out := v_detail::jsonb;
    if v_out->>'state' = 'denied' then
      perform dutychanges_record_denial(c_operation, p_idempotency_key, v_fingerprint, 'swap.denied', 'assignment',
                                        p_assignment_id);
    end if;
    return v_out;
  end;
end $$;

-- cancellation_request: the body of 20261059 with the same one change as swap_request.
create or replace function cancellation_request(
  p_idempotency_key text, p_assignment_id uuid, p_expected_version integer, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'cancellation.request';
  v_family uuid;
  v_org uuid;
  v_parent uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_out jsonb;
  v_asg assignments%rowtype;
  v_task tasks%rowtype;
  v_reason text;
  v_id uuid;
  v_version integer;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', p_assignment_id::text, p_expected_version::text, p_reason), 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  begin
    v_family := directory_actor_family();
    if v_family is null then
      perform platform_abort('denied', 'no_family');
    end if;
    if p_assignment_id is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    if not exists (select 1 from assignments a where a.id = p_assignment_id and a.family_id = v_family) then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if p_expected_version is null then
      perform platform_field_invalid('expected_version');
    end if;
    v_reason := nullif(btrim(coalesce(p_reason, '')), '');
    if char_length(v_reason) > 500 then
      perform platform_field_invalid('reason');
    end if;
    select f.organization_id into v_org from families f where f.id = v_family;
    select p.id into v_parent from parents p
     where p.account_id = auth.uid() and p.family_id = v_family and p.status = 'active';
    perform dutychanges_lock('{}'::uuid[], array[p_assignment_id]);
    select * into v_asg from assignments where id = p_assignment_id;
    if v_asg.family_id <> v_family then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if v_asg.status in ('swap_pending', 'cancellation_pending') then
      perform platform_abort('conflict', 'REQUEST_DUPLICATE');
    end if;
    if v_asg.version <> p_expected_version then
      perform platform_abort('invalidated', 'REQUEST_VERSION_STALE');
    end if;
    if v_asg.status <> 'active' then
      perform platform_abort('conflict', 'REQUEST_CONFLICT');
    end if;
    select * into v_task from tasks where id = v_asg.task_id;
    if v_task.origin_kind = 'weekend_slot' then
      perform platform_abort('conflict', 'SWAP_SLOT_FOLLOWS_WEEK');
    end if;
    if v_task.status <> 'open' or v_task.starts_at <= now() then
      perform platform_abort('conflict', 'DUTY_CLOSED');
    end if;

    update assignments set status = 'cancellation_pending' where id = v_asg.id;
    select a.version into v_version from assignments a where a.id = v_asg.id;
    insert into change_requests (organization_id, assignment_id, kind, requested_by_parent_id, source_task_id,
                                 source_assignment_version, reason, source_family_id)
    values (v_org, v_asg.id, 'cancellation', v_parent, v_asg.task_id, v_version, v_reason, v_asg.family_id)
    returning id into v_id;

    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_id);
    return platform_result('success', v_id, null) || jsonb_build_object('assignment_version', v_version);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    v_out := v_detail::jsonb;
    if v_out->>'state' = 'denied' then
      perform dutychanges_record_denial(c_operation, p_idempotency_key, v_fingerprint, 'cancellation.denied',
                                        'assignment', p_assignment_id);
    end if;
    return v_out;
  end;
end $$;

commit;
