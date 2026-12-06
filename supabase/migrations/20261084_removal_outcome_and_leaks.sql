begin;

-- ---------------------------------------------------------------------------------------------------
-- U3 of the data safety work: removal results and three small leaks (FR6, FR7, FR11). Forward-only: nothing already
-- applied is edited; each changed function is replaced here, starting from its latest body (lifecycle_run_core from
-- 20261082, lifecycle_run from 20261081, lifecycle_list from 20261073, recurring_duties_removal_apply from 20261079,
-- assignment_assign from 20261053).
--   1. The recurring-duty table lets a removal clear the account id of the person who skipped (BR7.3).
--   2. The recurring-duties step clears that account id for a parent removed alone (BR7.1); for a family's final run
--      it also clears the rows its parents skipped (BR7.2). The archive of a family keeps today's step, because the
--      family can still be restored.
--   3. The data protection list shows the outcome a run would produce, found by a trial that is always rolled back
--      (BR5.1, BR5.2).
--   4. The run knows the outcome the screen showed and refuses a different one with nothing changed (BR5.3, BR5.4).
--   5. A missing family is not told apart from one out of reach for a caller without super admin rights (BR6.1).
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- 1. The constraint (BR7.3). The old check of skipped rows is found in the catalogue, because it has no name of its
--    own, and replaced by a named one: an account id is required only while the removed flag is false. Rows already
--    flagged removed that still hold an account id are cleared in the same file, before the new check is added.
-- ---------------------------------------------------------------------------------------------------
do $$
declare
  v_found integer;
  v_old text;
begin
  if exists (select 1 from pg_constraint c
              where c.conrelid = to_regclass('recurring_occurrences') and c.conname = 'recurring_occurrences_skipped_check') then
    return;
  end if;
  select count(*), min(c.conname) into v_found, v_old
    from pg_constraint c
   where c.conrelid = to_regclass('recurring_occurrences') and c.contype = 'c'
     and pg_get_constraintdef(c.oid) like '%skipped_by_account_id IS NOT NULL%';
  if v_found <> 1 then
    raise exception 'the old skipped-row check of recurring_occurrences was not found exactly once (found %)', v_found;
  end if;
  execute format('alter table recurring_occurrences drop constraint %I', v_old);
end $$;

update recurring_occurrences set skipped_by_account_id = null
 where skipped_by_removed and skipped_by_account_id is not null;

alter table recurring_occurrences add constraint recurring_occurrences_skipped_check check (
  status <> 'skipped' or (skipped_at is not null and skipped_reason is not null
    and (skipped_by_account_id is not null or skipped_by_removed)
    and not (skipped_by_removed and skipped_by_parent_id is not null)
    and done_by_parent_id is null and done_at is null and not done_by_removed));

-- ---------------------------------------------------------------------------------------------------
-- 2. The recurring-duties step (BR7.1, BR7.2). The function gains a last parameter with a default of false, so every
--    caller of today behaves as before and the service role keeps its right. The flag is on only in the run that
--    anonymises or deletes a family and in that run's trial, so both execute the same code. Lock order as in 20261079:
--    the family row, the schedules ascending, the occurrences ascending.
-- ---------------------------------------------------------------------------------------------------
drop function recurring_duties_removal_apply(text, uuid);
create or replace function recurring_duties_removal_apply(p_subject_kind text, p_subject_id uuid, p_final boolean default false)
returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_org uuid;
  v_family uuid;
  v_parents uuid[];
  v_clear integer := 0;
  v_flag integer := 0;
begin
  if p_subject_kind = 'parent' then
    select p.organization_id, p.family_id into v_org, v_family from parents p where p.id = p_subject_id;
    if not found then
      return jsonb_build_object('to_clear', 0, 'to_flag', 0);
    end if;
    perform 1 from families f where f.id = v_family for no key update;
    perform 1 from recurring_schedules s
     where s.id in (select o.schedule_id from recurring_occurrences o
                     where o.done_by_parent_id = p_subject_id or o.skipped_by_parent_id = p_subject_id)
     order by s.id for update;
    perform 1 from recurring_occurrences o
     where o.done_by_parent_id = p_subject_id or o.skipped_by_parent_id = p_subject_id
     order by o.id for update;
    update recurring_occurrences set
      done_by_parent_id = case when done_by_parent_id = p_subject_id then null else done_by_parent_id end,
      done_by_removed = done_by_removed or coalesce(done_by_parent_id = p_subject_id, false),
      skipped_reason = case when skipped_by_parent_id = p_subject_id and skipped_reason <> 'kikapcsolva' then '—'
                            else skipped_reason end,
      -- BR7.1: the account id leaves with the parent id.
      skipped_by_account_id = case when skipped_by_parent_id = p_subject_id then null else skipped_by_account_id end,
      skipped_by_parent_id = case when skipped_by_parent_id = p_subject_id then null else skipped_by_parent_id end,
      skipped_by_removed = skipped_by_removed or coalesce(skipped_by_parent_id = p_subject_id, false)
     where done_by_parent_id = p_subject_id or skipped_by_parent_id = p_subject_id;
    get diagnostics v_clear = row_count;
  elsif p_subject_kind = 'family' then
    select f.organization_id into v_org from families f where f.id = p_subject_id;
    if not found then
      return jsonb_build_object('to_clear', 0, 'to_flag', 0);
    end if;
    perform 1 from families f where f.id = p_subject_id for no key update;
    select coalesce(array_agg(p.id order by p.id), '{}'::uuid[]) into v_parents
      from parents p where p.family_id = p_subject_id;
    perform 1 from recurring_schedules s
     where (s.owner_kind = 'family' and s.family_id = p_subject_id)
        or s.id in (select o.schedule_id from recurring_occurrences o where o.skipped_by_parent_id = any (v_parents))
     order by s.id for update;
    perform 1 from recurring_occurrences o where o.skipped_by_parent_id = any (v_parents) order by o.id for update;
    if coalesce(p_final, false) then
      -- BR7.2: the final run clears the person, the account and sets the removed flag on every row the family's
      -- parents skipped, before the accounts are erased.
      update recurring_occurrences set
        skipped_reason = case when skipped_reason not in ('kikapcsolva', '—') then '—' else skipped_reason end,
        skipped_by_account_id = null,
        skipped_by_parent_id = null,
        skipped_by_removed = true
       where skipped_by_parent_id = any (v_parents);
    else
      update recurring_occurrences set skipped_reason = '—'
       where skipped_by_parent_id = any (v_parents) and skipped_reason not in ('kikapcsolva', '—');
    end if;
    get diagnostics v_clear = row_count;
    select count(*)::integer into v_flag from recurring_schedules s
     where s.owner_kind = 'family' and s.family_id = p_subject_id;
  else
    return jsonb_build_object('to_clear', 0, 'to_flag', 0);
  end if;
  perform platform_audit_write('recurring_removal_applied', p_subject_kind, p_subject_id, v_org, null, 'success',
                               'cleared:' || v_clear::text || ':flagged:' || v_flag::text);
  return jsonb_build_object('to_clear', v_clear, 'to_flag', v_flag);
end $$;

-- From 20261073. The eleven steps in one place; the new last parameter (default false, so every caller of today is
-- unchanged) only reaches the recurring-duties step (BR7.2).
drop function lifecycle_removal_apply(text, uuid);
create or replace function lifecycle_removal_apply(p_subject_kind text, p_subject_id uuid, p_final boolean default false)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_steps jsonb := '[]'::jsonb;
begin
  v_steps := v_steps || lifecycle_removal_step('rota_planning', rota_planning_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('dutychanges', dutychanges_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('duties', duties_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('checklists', checklists_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('todo', todo_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('library', library_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('events', events_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('recurring_duties',
                                               recurring_duties_removal_apply(p_subject_kind, p_subject_id, p_final));
  v_steps := v_steps || lifecycle_removal_step('notifications', notifications_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('working_groups', working_groups_removal_apply(p_subject_kind, p_subject_id));
  v_steps := v_steps || lifecycle_removal_step('directory', directory_removal_apply(p_subject_kind, p_subject_id));
  return v_steps;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 3. The lock the run takes on the family's accounts, parents and memberships (U4's step, BR41.8), by ascending id.
--    Moved into one place so the run and the trial take the same locks in the same order. Internal.
-- ---------------------------------------------------------------------------------------------------
create or replace function lifecycle_lock_people(p_family_id uuid) returns void
language plpgsql security definer set search_path from current
as $$
declare
  v_erase uuid[];
begin
  select coalesce(array_agg(distinct x.account_id order by x.account_id), '{}'::uuid[]) into v_erase
    from (select k.account_id from removed_member_accounts k where k.family_id = p_family_id
          union
          select p.account_id from parents p where p.family_id = p_family_id and p.account_id is not null) x;
  perform 1 from accounts a where a.id = any (v_erase) order by a.id for update;
  perform 1 from parents p where p.family_id = p_family_id order by p.id for update;
  perform 1 from group_memberships m
   where m.parent_id in (select p.id from parents p where p.family_id = p_family_id)
   order by m.id for update;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 4. The outcome trial (BR5.1, BR5.2). For one family the plain check calls "anonymise", it runs the run's own steps
--    and the run's own reference check inside a block that always ends in a deliberate exception, so every write is
--    rolled back with it (rows, audit rows, notices, locks). The rest of the run (the key check, the account erasure and
--    the deletes of rows the reference check does not read) cannot change the outcome, so the trial skips it. It takes
--    the family row, then the duties and places, then the people, in the run's order. It answers the outcome word
--    'deleted' or 'anonymized', or null when it could not tell: the time budget is spent, the family is busy (a run or
--    another command holds it), or anything went wrong. Null makes the list show the plain outcome; the run's own
--    comparison (BR5.3) covers a difference. A cancelled query (a statement timeout) is not caught here and ends the
--    read. Internal: no role holds a right to it.
-- ---------------------------------------------------------------------------------------------------
create or replace function lifecycle_outcome_trial(p_family_id uuid, p_budget_started timestamptz) returns text
language plpgsql volatile security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_outcome text;
begin
  if clock_timestamp() - p_budget_started >= interval '3 seconds' then
    return null;
  end if;
  begin
    perform 1 from families f where f.id = p_family_id for no key update skip locked;
    if not found then
      raise exception using errcode = 'U3T01', message = 'busy';
    end if;
    perform lifecycle_lock_duties_and_places(p_family_id, true);
    perform lifecycle_lock_people(p_family_id);
    perform lifecycle_removal_apply('family', p_family_id, true);
    v_outcome := case when lifecycle_family_still_referenced(p_family_id) then 'anonymized' else 'deleted' end;
    raise exception using errcode = 'U3T01', message = v_outcome;
  exception
    when sqlstate 'U3T01' then
      get stacked diagnostics v_outcome = message_text;
      return case when v_outcome in ('deleted', 'anonymized') then v_outcome end;
    when others then
      return null;
  end;
end $$;

-- From 20261073. Same checks, same filter. The state of a family the plain check calls "anonymise" is the trial's
-- outcome for at most 10 families per read, newest removal first, and only while the 3 second budget of this read is
-- not spent; the others show the plain outcome. The state filter applies to the final state. Volatile, because the
-- trial writes and rolls back.
create or replace function lifecycle_list(p_state text default null) returns jsonb
language plpgsql volatile security definer set search_path from current
as $$
declare
  c_trial_cap constant integer := 10;
  v_org uuid;
  v_started timestamptz;
  v_items jsonb;
  v_trials jsonb := '{}'::jsonb;
  v_family uuid;
  v_outcome text;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  v_org := identity_actor_organization();
  if not has_super_scope(v_org) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  if p_state is not null and p_state not in ('eligible-delete', 'eligible-anonymize', 'blocked') then
    return platform_result('validation', null, 'filter_invalid');
  end if;
  -- One clock reading for the whole read (NFR6.2).
  v_started := clock_timestamp();
  select coalesce(jsonb_agg(candidate.item order by candidate.left_at, candidate.id), '[]'::jsonb) into v_items
    from (
      select f.id, f.archived_at as left_at,
             jsonb_build_object('family_id', f.id, 'version', f.version, 'display_name', f.display_name,
                                'archived_at', f.archived_at, 'state', c.state, 'blockers', c.blockers) as item
        from families f
        cross join lateral (
          select lifecycle_blockers(f.id) as blockers,
                 case
                   when jsonb_array_length(lifecycle_blockers(f.id)) > 0 then 'blocked'
                   when lifecycle_family_still_referenced(f.id) then 'eligible-anonymize'
                   else 'eligible-delete' end as state) c
       where f.organization_id = v_org and f.status = 'archived' and f.anonymized_at is null
    ) candidate;
  -- BR5.1, BR5.2: the trial, newest removal first, at most the cap. A "blocked" read needs none.
  if p_state is distinct from 'blocked' then
    for v_family in
      select (e.value->>'family_id')::uuid
        from jsonb_array_elements(v_items) e
       where e.value->>'state' = 'eligible-anonymize'
       order by (e.value->>'archived_at')::timestamptz desc, e.value->>'family_id' desc
       limit c_trial_cap
    loop
      v_outcome := lifecycle_outcome_trial(v_family, v_started);
      if v_outcome is not null then
        v_trials := v_trials || jsonb_build_object(v_family::text,
          case v_outcome when 'deleted' then 'eligible-delete' else 'eligible-anonymize' end);
      end if;
    end loop;
  end if;
  select coalesce(jsonb_agg(x.item order by x.ord), '[]'::jsonb) into v_items
    from (
      select s.ord,
             case when v_trials ? (s.value->>'family_id')
                  then jsonb_set(s.value, '{state}', to_jsonb(v_trials->>(s.value->>'family_id')))
                  else s.value end as item
        from jsonb_array_elements(v_items) with ordinality s(value, ord)
    ) x
   where p_state is null or x.item->>'state' = p_state;
  return platform_result('success', null, null) || jsonb_build_object('items', v_items);
end $$;

-- The one-family read behind the run's fingerprint (NFR6.2): the archived family's current name and standing as the
-- list shows it to this caller, without the trial. Same checks as the list; a family the list would not show (not
-- archived, already anonymised, other community, missing) answers nothing.
create or replace function lifecycle_candidate(p_family_id uuid) returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
  v_item jsonb;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  v_org := identity_actor_organization();
  if not has_super_scope(v_org) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  select jsonb_build_object('family_id', f.id, 'version', f.version, 'display_name', f.display_name)
    into v_item
    from families f
   where f.id = p_family_id and f.organization_id = v_org and f.status = 'archived' and f.anonymized_at is null;
  return platform_result('success', null, null) || jsonb_build_object('item', v_item);
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 5. The run (BR5.3, BR5.4, BR7.2). From 20261082 (core) and 20261081 (wrapper). New last parameter: the outcome the
--    screen showed, 'deleted' or 'anonymized'. It joins the repeated-click content, so the same key with another
--    expected outcome is a reused key; a call without it behaves as before. After the steps the actual outcome is
--    decided; when it differs from the expected one the whole run is rolled back (the steps with it, no stored answer,
--    no audit row) and the refusal carries both outcomes. The final flag makes the recurring-duties step clear the
--    rows the family's parents skipped (BR7.2). The people are locked by the shared helper.
-- ---------------------------------------------------------------------------------------------------
drop function lifecycle_run(text, uuid, integer, boolean, text, text);
drop function lifecycle_run_core(text, uuid, integer, boolean, text, text);

create or replace function lifecycle_run_core(
  p_idempotency_key text, p_family_id uuid, p_expected_version integer, p_confirmed boolean,
  p_check_value text, p_current_fingerprint text, p_expected_outcome text default null
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  c_operation constant text := 'lifecycle.run';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_family families%rowtype;
  v_blockers jsonb;
  v_accounts uuid[];
  v_erase uuid[];
  v_steps jsonb;
  v_account uuid;
  v_parent uuid;
  v_result jsonb;
  v_audit uuid;
  v_outcome text;
  v_grant record;
  v_names text[];
  v_name text;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 150 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  -- BR5.4: the expected outcome is part of the content; concat_ws leaves a missing one out, so a call without it
  -- has the content it always had.
  v_fingerprint := encode(sha256(convert_to(
    concat_ws('|', p_family_id::text, p_expected_version::text, p_confirmed::text, p_expected_outcome), 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed')
      || lifecycle_stored_result_details(c_operation, p_idempotency_key);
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
    if p_expected_outcome is not null and p_expected_outcome not in ('deleted', 'anonymized') then
      perform platform_field_invalid('expected_outcome');
    end if;
    select * into v_family from families where id = p_family_id and organization_id = v_org for no key update;
    if not found then
      perform platform_abort('validation', 'family_not_found');
    end if;
    if p_expected_version is null then
      perform platform_field_invalid('expected_version');
    end if;
    if v_family.version <> p_expected_version then
      perform platform_abort('invalidated', 'LIFECYCLE_STALE');
    end if;
    v_blockers := lifecycle_blockers(p_family_id);
    if v_family.status <> 'archived' then
      v_blockers := v_blockers || '["not_archived"]'::jsonb;
    elsif v_family.anonymized_at is not null then
      v_blockers := v_blockers || '["already_anonymized"]'::jsonb;
    end if;
    if jsonb_array_length(v_blockers) > 0 then
      perform platform_abort('conflict', 'LIFECYCLE_BLOCKED',
        jsonb_build_object('deferred', true, 'blockers', v_blockers));
    end if;
    if p_confirmed is distinct from true then
      perform platform_abort('conflict', 'LIFECYCLE_CONFIRMATION_REQUIRED');
    end if;

    -- BR1.4, BR3.2: the key check, before any write. A missing or different key changes nothing.
    perform platform_fingerprint_key_ensure(p_check_value);
    if p_current_fingerprint is null or p_current_fingerprint !~ '^[0-9a-f]{64}$' then
      perform platform_abort('validation', 'request_invalid');
    end if;
    -- BR2.5, BR3.1: the names to block, and their per-key locks in ascending order, right after the family row.
    select coalesce(array_agg(distinct n order by n), '{}'::text[]) into v_names
      from (select substring(l.source_key from 12) as n
              from migration_loads l
             where l.family_id = p_family_id and l.source_key ~ '^u15:family:[0-9a-f]{64}$'
            union
            select p_current_fingerprint) x;
    foreach v_name in array v_names loop
      perform platform_fingerprint_lock(v_name);
    end loop;

    -- BR4.1, BR4.2: every duty ascending, then every place ascending, in one pass.
    perform lifecycle_lock_duties_and_places(p_family_id, true);

    -- BR5.1: the accounts to erase are the kept links and any parent still linked.
    select coalesce(array_agg(distinct x.account_id order by x.account_id), '{}'::uuid[]) into v_erase
      from (select k.account_id from removed_member_accounts k where k.family_id = p_family_id
            union
            select p.account_id from parents p where p.family_id = p_family_id and p.account_id is not null) x;

    -- U4's step (BR41.8): the accounts, the parents and the memberships of the family are locked by ascending id.
    perform lifecycle_lock_people(p_family_id);

    v_accounts := lifecycle_subject_accounts('family', p_family_id);
    -- BR7.2: the final flag; BR5.3: the same steps the trial runs.
    v_steps := lifecycle_removal_apply('family', p_family_id, true);

    -- BR5.3: the outcome is known only now. When it is not the one the screen showed, nothing of this run stays.
    if p_expected_outcome is not null then
      v_outcome := case when lifecycle_family_still_referenced(p_family_id) then 'anonymized' else 'deleted' end;
      if v_outcome <> p_expected_outcome then
        perform platform_abort('conflict', 'LIFECYCLE_OUTCOME_CHANGED',
          jsonb_build_object('expected_outcome', p_expected_outcome, 'actual_outcome', v_outcome));
      end if;
    end if;

    -- BR3.1: both names are blocked, whichever outcome the run reaches.
    insert into blocked_family_names (organization_id, fingerprint)
    select v_org, n from unnest(v_names) as n
    on conflict do nothing;

    -- A grant the steps left, if any, ends with the reason removed before the account links are cleared (BR41.8).
    for v_grant in
      select g.id, g.scope_id as group_id, p.id as parent_id
        from app_role_grants g join parents p on p.account_id = g.subject_id
       where p.family_id = p_family_id and g.role = 'group_admin' and g.scope_type = 'group' and g.revoked_at is null
       order by g.id
    loop
      perform end_admin(v_grant.parent_id, v_grant.group_id, 'removed');
    end loop;

    -- The last super admin stays protected, with the run's own refusal of today (BR35.2, NFR6.10): any other step
    -- already taken is rolled back.
    if exists (select 1 from app_role_grants g join accounts a on a.id = g.subject_id
                where g.subject_id = any (v_erase) and g.role = 'super_admin' and g.organization_id = v_org
                  and g.revoked_at is null and a.status = 'active')
       and identity_lock_super_admins(v_org) <= 1 then
      perform platform_abort('conflict', 'LIFECYCLE_BLOCKED',
        jsonb_build_object('deferred', true, 'blockers', jsonb_build_array('account_last_super_admin')));
    end if;
    -- A parent still linked ends its sign-in the way a removal does.
    for v_parent in
      select p.id from parents p where p.family_id = p_family_id and p.account_id is not null order by p.id
    loop
      perform identity_end_parent_sign_in(v_parent);
    end loop;

    -- Every invitation of the family goes, whatever its status.
    delete from invitations i
     where (i.scope_type = 'family' and i.scope_id = p_family_id)
        or i.target_id in (select p.id from parents p where p.family_id = p_family_id);

    delete from email_change_requests where account_id = any (v_erase);
    delete from parent_profiles where parent_id in (select p.id from parents p where p.family_id = p_family_id);
    delete from group_memberships where parent_id in (select p.id from parents p where p.family_id = p_family_id);
    delete from family_year_standings where family_id = p_family_id;
    -- BR3.3: the load record goes on both outcomes; only the blocked fingerprint remains of the row.
    delete from migration_loads where family_id = p_family_id;
    -- BR5.1: the kept links go on both outcomes; the accounts are erased below.
    delete from removed_member_accounts where family_id = p_family_id;

    if lifecycle_family_still_referenced(p_family_id) then
      update contribution_notes set text = ''
       where assignment_id in (select a.id from assignments a where a.family_id = p_family_id);
      update change_requests set reason = null
       where assignment_id in (select a.id from assignments a where a.family_id = p_family_id) and reason is not null;
      update parents set account_id = null, display_name = 'Anonimizált szülő'
       where family_id = p_family_id;
      update children set display_name = 'Anonimizált gyermek' where family_id = p_family_id;
      update families set display_name = 'Anonimizált család', anonymized_at = now() where id = p_family_id;
      v_outcome := 'anonymized';
      v_audit := platform_audit_write('lifecycle.anonymize', 'family', p_family_id, v_org, null, 'success',
                                      lifecycle_audit_details(v_steps, cardinality(v_accounts)));
    else
      -- Nothing of history points here, so nothing may be left pointing at an id that is gone (NFR11.4): the rights
      -- scoped to the family go too.
      delete from app_role_grants where scope_type = 'family' and scope_id = p_family_id;
      delete from parents where family_id = p_family_id;
      delete from children where family_id = p_family_id;
      delete from families where id = p_family_id;
      v_outcome := 'deleted';
      v_audit := platform_audit_write('lifecycle.delete', 'family', p_family_id, v_org, null, 'success',
                                      lifecycle_audit_details(v_steps, cardinality(v_accounts)));
    end if;

    -- BR5.1: every kept account is erased, with the outcome as the reason.
    foreach v_account in array v_erase loop
      perform identity_erase_account(v_account,
        case v_outcome when 'deleted' then 'family_deleted' else 'family_anonymised' end);
    end loop;

    v_result := jsonb_build_object('outcome', v_outcome, 'audit_event_id', v_audit, 'steps', v_steps,
                                   'erasures', identity_erasure_list(v_erase));
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_family_id);
    perform lifecycle_store_result_details(c_operation, p_idempotency_key, v_result);
    return platform_result('success', p_family_id, null) || v_result;
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

create or replace function lifecycle_run(
  p_idempotency_key text, p_family_id uuid, p_expected_version integer, p_confirmed boolean,
  p_check_value text, p_current_fingerprint text, p_expected_outcome text default null
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_result jsonb;
  v_org uuid;
  v_parents uuid[] := '{}'::uuid[];
  v_accounts uuid[] := '{}'::uuid[];
  v_account uuid;
begin
  v_org := identity_actor_organization();
  if p_family_id is not null and v_org is not null and current_session_is_active() and has_super_scope(v_org) then
    if not lifecycle_lock_standing(v_org, 'family', p_family_id) then
      return platform_result('denied', null, 'session_inactive');
    end if;
    perform 1 from families f where f.id = p_family_id and f.organization_id = v_org for no key update;
    if found then
      select coalesce(array_agg(p.id), '{}'::uuid[]),
             coalesce(array_agg(p.account_id) filter (where p.account_id is not null), '{}'::uuid[])
        into v_parents, v_accounts
        from parents p where p.family_id = p_family_id;
    end if;
  end if;
  v_result := lifecycle_run_core(p_idempotency_key, p_family_id, p_expected_version, p_confirmed,
                                 p_check_value, p_current_fingerprint, p_expected_outcome);
  if v_result->>'state' = 'success' and v_result->>'code' is distinct from 'replayed' then
    perform notification_after_lifecycle(p_family_id, v_parents);
    foreach v_account in array v_accounts loop
      perform identity_bump_authorization_version(v_account);
    end loop;
  end if;
  return v_result;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 6. The assign wrapper (BR6.1). From 20261053. A caller who is not a super admin and does not reach the task's group
--    gets the command's own denial for any family, missing or not: the standing check, whose answer depends on the
--    family, is not run for that caller. A caller who does reach the group has the check scoped to the community, so a
--    family of another community is not judged. Super admins are unchanged. No row lock is added.
-- ---------------------------------------------------------------------------------------------------
create or replace function assignment_assign(
  p_idempotency_key text, p_task_id uuid, p_family_id uuid, p_expected_version integer
) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_result jsonb;
  v_refusal jsonb;
  v_org uuid;
  v_group uuid;
  v_judge boolean;
begin
  if duty_rota_managed(array[p_task_id], 'admin') then
    return platform_result('conflict', null, 'DUTY_ROTA_MANAGED');
  end if;
  v_org := identity_actor_organization();
  if current_session_is_active() and p_family_id is not null and coalesce(directory_is_admin(v_org), false) then
    v_judge := true;
    if not coalesce(has_super_scope(v_org), false) then
      select t.group_id into v_group from tasks t where t.id = p_task_id and t.organization_id = v_org;
      v_judge := found and coalesce(has_core_scope(v_org, v_group), false)
                 and exists (select 1 from families f where f.id = p_family_id and f.organization_id = v_org);
    end if;
    if v_judge then
      v_refusal := duty_standing_check_task(p_family_id, p_task_id);
      if v_refusal is not null then
        return v_refusal;
      end if;
    end if;
  end if;
  v_result := assignment_assign_core(p_idempotency_key, p_task_id, p_family_id, p_expected_version);
  if v_result->>'state' = 'success' and v_result->>'code' is distinct from 'replayed' then
    perform notification_after_place_added((v_result->>'reference')::uuid);
  end if;
  return v_result;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 7. Function rights. Every new or replaced function starts with no rights, then the explicit grants: the run and the
--    list go to signed-in accounts (each checks its caller itself), the assign wrapper as before, the
--    recurring step to the service role as U9 gave it, the rest to nobody.
-- ---------------------------------------------------------------------------------------------------
revoke all on function
  recurring_duties_removal_apply(text, uuid, boolean),
  lifecycle_removal_apply(text, uuid, boolean),
  lifecycle_lock_people(uuid),
  lifecycle_outcome_trial(uuid, timestamptz),
  lifecycle_list(text),
  lifecycle_candidate(uuid),
  lifecycle_run_core(text, uuid, integer, boolean, text, text, text),
  lifecycle_run(text, uuid, integer, boolean, text, text, text),
  assignment_assign(text, uuid, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function
  recurring_duties_removal_apply(text, uuid, boolean)
  to service_role;
grant execute on function
  lifecycle_list(text),
  lifecycle_candidate(uuid),
  lifecycle_run(text, uuid, integer, boolean, text, text, text),
  assignment_assign(text, uuid, uuid, integer)
  to authenticated;

commit;
