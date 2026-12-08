begin;

-- ---------------------------------------------------------------------------------------------------
-- QA-36 database fixes (QA-36-01, QA-36-05, QA-36-07; FR1, FR5, FR7 of the QA defect fixes). Forward-only: nothing
-- already applied is edited; each changed function is replaced here, starting from its latest body
-- (coordination_duty_view from 20261047, notification_after_place_added and notification_after_place_removed from
-- 20261038, notice_facts_task from 20261053, lifecycle_blockers from 20261032, family_restore from 20261073).
--   1. The duty view says why a sign-up would be refused for the calling family, in a fixed order: the event was
--      cancelled, the duty has started, it is closed, it is a rota duty, the family may not hold it. Its state is
--      'available' only when the sign-up would succeed; a refused duty reads 'closed' (or 'ineligible' for the
--      family's standing). A full duty and the family's own place keep their states (FR1.1, FR1.2, FR1.4). The
--      sign-up command keeps every refusal it has (FR1.3).
--   2. A place added by a sign-up or by an administrator, and a place an administrator removed, are told to the
--      family's active parents through notice_send, which writes the in-app notice and queues its e-mail, like the
--      rota and weekend-pick notices. An administrator's assignment has its own kind, assigned_by_admin. The once key
--      is the kind, the place and its version: a repeated command (which the wrappers skip anyway) adds nothing, and
--      a new place on the same duty (a sign-up after a cancellation) is a new event with its own notice. The reminder
--      planning of the old hooks is kept (FR5.1 to FR5.5).
--   3. A family can be restored only strictly before archived_at plus 30 days. The window is one expression,
--      family_in_restore_window, used by both lifecycle_blockers (the grace period) and family_restore, so the two
--      cannot disagree. The restore checks it after it holds the family row, and refuses with RESTORE_WINDOW_PASSED.
--      family_restore_window answers the archive screen whether the restore is still allowed (FR7.1 to FR7.5).
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- 1. The duty view (QA-36-01). From 20261047, with the sign-up refusal reason and the state that follows it.
--    The standing check (the changeover rule of 20261053) runs only for a family that has a year standing other than
--    staying, so the list of every duty stays cheap for everyone else.
-- ---------------------------------------------------------------------------------------------------
create or replace function coordination_duty_view(p_task_id uuid, p_family_id uuid) returns jsonb
language sql stable security definer set search_path from current
as $$
  select jsonb_build_object(
      'id', t.id,
      'title', t.title,
      'due_at', t.starts_at,
      'location', t.location,
      'version', t.version,
      'signup_open', (t.status = 'open' and t.starts_at > now()),
      'signup_block', case when own.id is null and taken.n < t.capacity then block.reason end,
      'state', case
        when own.id is not null then
          case own.status when 'swap_pending' then 'swap-pending'
                          when 'cancellation_pending' then 'cancellation-pending'
                          else 'assigned' end
        when taken.n >= t.capacity then 'full'
        when block.reason = 'ineligible' then 'ineligible'
        when block.reason is not null then 'closed'
        else 'available' end,
      'assignment_id', own.id,
      'assignment_version', own.version)
    from tasks t
    left join lateral (
      select a.id, a.status, a.version from assignments a
       where a.task_id = t.id and a.family_id = p_family_id and a.status <> 'removed') own on true
    cross join lateral (
      select count(*) as n from assignments a where a.task_id = t.id and a.status <> 'removed') taken
    cross join lateral (
      select case
        when exists (select 1 from events e where e.id = t.event_id and e.status = 'cancelled') then 'event_cancelled'
        when t.starts_at <= now() then 'started'
        when t.status <> 'open' then 'closed'
        when t.origin_kind not in ('manual', 'animal_slot') then 'rota_managed'
        when case when exists (select 1 from family_year_standings s
                                where s.family_id = p_family_id and s.standing <> 'staying')
                  then duty_standing_check_task(p_family_id, t.id) is not null
                  else false end then 'ineligible'
      end as reason) block
   where t.id = p_task_id
$$;

-- ---------------------------------------------------------------------------------------------------
-- 2. Duty notices with e-mail (QA-36-05).
-- ---------------------------------------------------------------------------------------------------
insert into notice_kinds (kind, target_type, title_prefix, label, added_by) values
  ('assigned_by_admin', 'task', 'Az adminisztrátor beosztott titeket:', 'Adminisztrátori beosztás', 'qa36')
on conflict (kind) do nothing;

-- From 20261053, with the line of the new kind. Everything else is unchanged.
create or replace function notice_facts_task(p_target_id uuid, p_parent_id uuid, p_kind text)
returns table (item_name text, item_date date, path text, full_title text, detail text)
language sql stable security definer set search_path from current
as $$
  select t.title,
         (t.starts_at at time zone 'Europe/Budapest')::date,
         case when p_kind in ('weekend_pick_overdue', 'weekend_picker_missing') then '/admin'
              when t.origin_kind in ('rota_week', 'weekend_slot') then '/szulo/beosztas/' || t.id::text
              else '/szulo/feladatok/' || t.id::text end,
         null::text,
         case p_kind
           when 'rota_week_reminder' then t.title || ', ' || ctx.week_text
           when 'weekend_pick_reminder' then
             'Válasszatok egy nyitást vagy zárást a hétvégéhez (' || ctx.week_text
             || '): szombat éjfélig lehet választani, péntek délig módosítani.'
           when 'weekend_pick_overdue' then
             'Egy család még nem választott hétvégi nyitást vagy zárást (' || t.title || ', ' || ctx.week_text
             || '). A névsor a "Ki nem választott?" listán van.'
           when 'weekend_pick_assigned' then
             'Az adminisztrátor kijelölte a hétvégi feladatotokat: ' || t.title || ', '
             || to_char((t.starts_at at time zone 'Europe/Budapest')::date, 'YYYY. MM. DD.') || '.'
           when 'weekend_slot_returned' then
             'Nincs család, amely a hétvégi nyitást vagy zárást választaná (' || ctx.week_text
             || '), ezért a hétvégi feladatok nálatok maradnak.'
           when 'weekend_picker_missing' then
             'Nincs család az előkertre vagy a belső takarításra (' || ctx.week_text
             || '), a hétvégi feladatok a hétvégi családnál maradnak.'
           when 'assigned_by_admin' then
             'Az adminisztrátor beosztotta a családotokat erre a feladatra: ' || t.title || ', '
             || to_char((t.starts_at at time zone 'Europe/Budapest')::date, 'YYYY. MM. DD.') || '.'
         end
    from tasks t
    join parents p on p.id = p_parent_id and p.organization_id = t.organization_id
    cross join lateral (
      select to_char(c.week_start, 'YYYY. MM. DD.') || ' – ' || to_char(c.week_start + 6, 'MM. DD.') as week_text
        from (select coalesce(
                       (select w.week_start from rota_weeks w where t.origin_kind = 'rota_week' and w.id = t.origin_id),
                       (select ww.week_start from weekend_slots s join rota_weeks ww on ww.id = s.weekend_week_id
                         where t.origin_kind = 'weekend_slot' and s.id = t.origin_id),
                       (t.starts_at at time zone 'Europe/Budapest')::date) as week_start) c
    ) ctx
   where t.id = p_target_id
$$;

-- A place was added (a sign-up, or an administrator's assignment): tell the family's active parents (notice and
-- e-mail) and add the family to the task's jobs. From 20261038; the notice now goes through notice_send.
create or replace function notification_after_place_added(p_assignment_id uuid) returns void
language plpgsql security definer set search_path from current
as $$
declare
  v_a assignments%rowtype;
  v_kind text;
  v_parents uuid[];
begin
  select * into v_a from assignments where id = p_assignment_id;
  if not found then
    return;
  end if;
  v_kind := case when v_a.source = 'admin_assign' then 'assigned_by_admin' else 'sign_up_confirmed' end;
  v_parents := rota_notice_parents(v_a.family_id);
  if cardinality(v_parents) > 0 then
    perform notice_send(v_parents, v_kind, 'task', v_a.task_id,
                        v_kind || ':' || v_a.id::text || ':' || v_a.version::text);
  end if;
  perform reminder_plan(v_a.task_id);
end $$;

-- A place was removed by an administrator: tell the family's active parents (notice and e-mail) and take the family
-- out of the task's jobs. From 20261038; the notice now goes through notice_send.
create or replace function notification_after_place_removed(p_assignment_id uuid) returns void
language plpgsql security definer set search_path from current
as $$
declare
  v_a assignments%rowtype;
  v_parents uuid[];
begin
  select * into v_a from assignments where id = p_assignment_id;
  if not found then
    return;
  end if;
  v_parents := rota_notice_parents(v_a.family_id);
  if cardinality(v_parents) > 0 then
    perform notice_send(v_parents, 'place_removed', 'task', v_a.task_id,
                        'place_removed:' || v_a.id::text || ':' || v_a.version::text);
  end if;
  perform reminder_plan(v_a.task_id);
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 3. The 30-day restore window (QA-36-07).
-- ---------------------------------------------------------------------------------------------------

-- The one expression of the window: true while the family left less than 30 days ago. Internal.
create or replace function family_in_restore_window(p_family_id uuid) returns boolean
language sql stable security definer set search_path from current
as $$
  select exists (select 1 from families f
                  where f.id = p_family_id and f.archived_at > now() - interval '30 days')
$$;

-- From 20261032. The grace period is the restore window; the hold blocker is unchanged.
create or replace function lifecycle_blockers(p_family_id uuid) returns jsonb
language sql stable security definer set search_path from current
as $$
  select coalesce(jsonb_agg(blocker order by blocker), '[]'::jsonb) from (
    select 'grace_period' as blocker
     where family_in_restore_window(p_family_id)
    union all
    select 'hold'
     where exists (select 1 from lifecycle_holds h
                    where h.target_type = 'family' and h.target_id = p_family_id and h.released_at is null)
  ) blockers
$$;

-- From 20261073. One change: after the family row is held (the first row lock, as before), a family whose window
-- has passed is refused with RESTORE_WINDOW_PASSED and stays archived. The data-lifecycle run takes the same family
-- row, so a restore and a run of the same family wait for each other and only one of them can succeed.
create or replace function family_restore(p_idempotency_key text, p_family_id uuid, p_expected_version integer)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'family.restore';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_family families%rowtype;
  v_account uuid;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', p_family_id::text, p_expected_version::text), 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  begin
    if not has_super_scope(v_org) then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if p_family_id is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    select * into v_family from families where id = p_family_id and organization_id = v_org for update;
    if not found then
      perform platform_abort('validation', 'family_not_found');
    end if;
    if p_expected_version is null then
      perform platform_field_invalid('expected_version');
    end if;
    if v_family.version <> p_expected_version then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    if v_family.status <> 'archived' or v_family.anonymized_at is not null then
      perform platform_abort('conflict', 'RESTORE_CONFLICT');
    end if;
    -- FR7.1, FR7.2: read under the family row lock, with the window's own expression.
    if not family_in_restore_window(p_family_id) then
      perform platform_abort('conflict', 'RESTORE_WINDOW_PASSED');
    end if;

    update parents set status = 'active'
     where family_id = p_family_id and status <> 'active' and display_name <> 'Anonimizált szülő';
    update children set status = 'active' where family_id = p_family_id and status <> 'active';
    update families set status = 'active', archived_at = null where id = p_family_id;
    for v_account in select p.account_id from parents p where p.family_id = p_family_id and p.account_id is not null loop
      perform identity_bump_authorization_version(v_account);
    end loop;

    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_family_id);
    return platform_result('success', p_family_id, null) || jsonb_build_object('version', v_family.version + 1);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

comment on function family_restore(text, uuid, integer) is
  'Data safety U2 (BR4.1, BR4.2): keeps every kept link in removed_member_accounts and leaves the accounts '
  'deactivated; a restored member signs in again only by accepting a new invitation at their address. '
  'QA-36-07 (FR7.1, FR7.2): refused with RESTORE_WINDOW_PASSED from archived_at plus 30 days on.';

-- The archive screen's question (FR7.3, FR7.4): may this archived family still be restored? Super admins only, like
-- the restore itself. A family that is not archived, already anonymised, of another community or missing answers
-- family_not_found.
create or replace function family_restore_window(p_family_id uuid) returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  v_org := identity_actor_organization();
  if not coalesce(has_super_scope(v_org), false) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  if not exists (select 1 from families f
                  where f.id = p_family_id and f.organization_id = v_org and f.status = 'archived'
                    and f.anonymized_at is null) then
    return platform_result('validation', null, 'family_not_found');
  end if;
  return platform_result('success', p_family_id, null)
    || jsonb_build_object('restore_allowed', family_in_restore_window(p_family_id));
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 4. Function rights. Every new or replaced function starts with no rights, then the explicit grants: the restore
--    and the screen's window question go to signed-in accounts (each checks its caller itself); the view, the hooks,
--    the facts function, the blockers and the window expression stay with nobody.
-- ---------------------------------------------------------------------------------------------------
revoke all on function
  coordination_duty_view(uuid, uuid),
  notice_facts_task(uuid, uuid, text),
  notification_after_place_added(uuid),
  notification_after_place_removed(uuid),
  family_in_restore_window(uuid),
  lifecycle_blockers(uuid),
  family_restore(text, uuid, integer),
  family_restore_window(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  family_restore(text, uuid, integer),
  family_restore_window(uuid)
  to authenticated;

commit;
