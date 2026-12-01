-- An administrator's weekend pick must not follow a week to another family (U7 code review finding R-23). The admin
-- list now also names the picking family, the screen sends it back with the pick, and weekend_pick_assign refuses the
-- call as out of date (VERSION_CONFLICT) when the week's family is another one by then: changed while the screen was
-- open, or while the pick was being saved. weekend_pick_step, the parents' weekend_pick_set and the lock order of
-- 20261075 are unchanged, and no lock is added. Forward-only: earlier files are not edited.
begin;

-- The four-input form is removed, so that no call can leave the shown family out.
drop function weekend_pick_assign(text, uuid, text, integer);

-- The body of 20261053 with the family the screen showed. The slot is checked before weekend_pick_step is called, so a
-- refusal of the input comes before any answer about the week. When the step returns, the family is compared while the
-- step's locks are still held, and a mismatch undoes everything the step wrote. When the step itself refuses, the row
-- locks it took are released with its undone work (the family locks of rota_lock_families stay), so the comparison reads
-- the latest committed family. That path always ends in a refusal: VERSION_CONFLICT when the family differs, otherwise
-- the step's own answer.
create or replace function weekend_pick_assign(
  p_idempotency_key text, p_rota_week_id uuid, p_slot text, p_expected_version integer, p_expected_family_id uuid
) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'weekend_pick.assign';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_week rota_weeks%rowtype;
  v_done jsonb;
  v_parents uuid[];
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(
    concat_ws('|', p_rota_week_id::text, p_slot, p_expected_version::text, p_expected_family_id::text), 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  begin
    if not coalesce(has_super_scope(v_org), false) then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if p_rota_week_id is null or p_expected_family_id is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    select * into v_week from rota_weeks w where w.id = p_rota_week_id and w.organization_id = v_org;
    if not found then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    -- The slot is input: the same two answers as weekend_pick_step gives, but before anything about the week.
    if p_slot is null or p_slot not in ('saturday_opening', 'saturday_closing', 'sunday_opening', 'sunday_closing',
                                        'shelter_cleaning') then
      perform platform_abort('validation', 'request_invalid');
    end if;
    if p_slot = 'shelter_cleaning' then
      perform platform_abort('validation', 'WEEKEND_SLOT_NOT_PICKABLE');
    end if;
    perform rota_lock_families(v_org);
    begin
      v_done := weekend_pick_step(v_week.id, p_slot, p_expected_version, 'administrator', now());
    exception when sqlstate 'U3R00' then
      get stacked diagnostics v_detail = pg_exception_detail;
      if (select w.family_id from rota_weeks w where w.id = v_week.id) is distinct from p_expected_family_id then
        perform platform_abort('conflict', 'VERSION_CONFLICT');
      end if;
      raise;
    end;
    -- Also when the step changed nothing: the pick it found then belongs to a week the screen did not show.
    if (select w.family_id from rota_weeks w where w.id = v_week.id) is distinct from p_expected_family_id then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    if (v_done->>'changed')::boolean then
      select coalesce(array_agg(p.id order by p.id), '{}'::uuid[]) into v_parents
        from parents p join families f on f.id = p.family_id
       where p.family_id = p_expected_family_id and p.account_id is not null and p.status = 'active'
         and f.status = 'active';
      if cardinality(v_parents) > 0 then
        perform notice_send(v_parents, 'weekend_pick_assigned', 'task', (v_done->>'duty_id')::uuid,
                            'weekend_pick_assigned:' || (v_done->>'duty_id') || ':' || (v_done->>'pick_id') || ':'
                            || (select pk.version::text from weekend_picks pk where pk.id = (v_done->>'pick_id')::uuid));
      end if;
      perform platform_audit_write('weekend_pick.assign', 'rota_week', v_week.id, v_org, null, 'success', 'slot:' || p_slot);
    end if;
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success',
                                       (v_done->>'pick_id')::uuid);
    return platform_result('success', (v_done->>'pick_id')::uuid, null)
      || jsonb_build_object('duty_id', v_done->>'duty_id');
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

revoke all on function weekend_pick_assign(text, uuid, text, integer, uuid)
  from public, anon, authenticated, service_role;
grant execute on function weekend_pick_assign(text, uuid, text, integer, uuid) to authenticated;

-- The body of 20261053; both parts also return the picking family's id (family_id). Rights are unchanged.
create or replace function weekend_unpicked_list() returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
  v_year school_years%rowtype;
  v_plan rota_plans%rowtype;
  v_now timestamptz := now();
  v_open jsonb;
  v_missed jsonb;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  v_org := identity_actor_organization();
  if v_org is null or not coalesce(has_super_scope(v_org), false) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  select * into v_year from school_years s where s.id = rota_pick_school_year(v_org);
  if found then
    select * into v_plan from rota_plans p where p.school_year_id = v_year.id and p.status = 'published';
  end if;
  if v_plan.id is null then
    return platform_result('success', null, null)
      || jsonb_build_object('items', '[]'::jsonb, 'missed', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'rota_week_id', w.id, 'job', w.job, 'week_start', w.week_start,
           'family_id', w.family_id,
           'family_display_name', family_display_name(w.family_id),
           'weekend_family_display_name', family_display_name(ww.family_id),
           'picks_close_at', t.saturday, 'change_until', t.friday_noon,
           'free_slots', (select coalesce(jsonb_agg(jsonb_build_object('slot', x->>'slot', 'duty_id', x->>'duty_id',
                                                                         'place_version', (x->>'place_version')::integer)), '[]'::jsonb)
                            from jsonb_array_elements(weekend_picking_state(ww.id, v_now)->'slots') x
                           where (x->>'held_by_weekend_family')::boolean and x->>'slot' <> 'shelter_cleaning'))
         order by w.week_start, rota_job_order(w.job)), '[]'::jsonb)
    into v_open
    from rota_weeks w
    join rota_weeks ww on ww.plan_id = w.plan_id and ww.job = 'weekend_animal_care' and ww.week_start = w.week_start
    cross join lateral rota_week_times(w.week_start) t
   where w.plan_id = v_plan.id and w.job in ('indoor_cleaning', 'front_garden')
     and weekend_pick_owed(w.id) and v_now < t.saturday
     and not exists (select 1 from weekend_picks pk where pk.rota_week_id = w.id);
  select coalesce(jsonb_agg(jsonb_build_object(
           'rota_week_id', w.id, 'job', w.job, 'week_start', w.week_start,
           'family_id', w.family_id,
           'family_display_name', family_display_name(w.family_id),
           'weekend_family_display_name', family_display_name(ww.family_id))
         order by w.week_start, rota_job_order(w.job)), '[]'::jsonb)
    into v_missed
    from rota_weeks w
    join rota_weeks ww on ww.plan_id = w.plan_id and ww.job = 'weekend_animal_care' and ww.week_start = w.week_start
    cross join lateral rota_week_times(w.week_start) t
   where w.plan_id = v_plan.id and w.job in ('indoor_cleaning', 'front_garden')
     and weekend_pick_owed(w.id) and v_now >= t.saturday
     and not exists (select 1 from weekend_picks pk where pk.rota_week_id = w.id);
  return platform_result('success', v_plan.id, null) || jsonb_build_object('items', v_open, 'missed', v_missed);
end $$;

commit;
