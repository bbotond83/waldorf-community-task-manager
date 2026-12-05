begin;

-- ---------------------------------------------------------------------------------------------------
-- U2 of the data safety work, part FR3: the spreadsheet load never creates a removed family again. Forward-only:
-- nothing already applied is edited; each changed function is replaced here, starting from its latest body
-- (migration_load_family from 20261074; lifecycle_run_core and lifecycle_run from 20261079).
--   1. A family name is remembered only as a keyed fingerprint (HMAC-SHA256 with a secret key the database never sees,
--      BR1.1, BR1.2). The database keeps one check value per copy, recorded by the first use and never changed (BR1.3);
--      every call that saves or checks fingerprints carries it, and a different one changes nothing (BR1.4).
--   2. Every anonymise-or-delete run blocks the loaded and the current name (BR3.1) and deletes the load record on both
--      outcomes (BR3.3). A load of a blocked name creates nothing (BR2.3).
--   3. The load and the run take one shared per-key lock for each fingerprint (BR2.5): the run right after its family
--      row and before any duty or place row, the load before it creates any row.
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- 1. Tables (entities.md: FingerprintKeyCheck, BlockedFamilyName). No name, contact detail, family id or parent id is
--    stored. Row-level security on and no policy: no application role reads or writes them (S4).
-- ---------------------------------------------------------------------------------------------------
create table fingerprint_key_check (
  id boolean primary key default true check (id),
  check_value text not null check (check_value ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz not null default now()
);

create table blocked_family_names (
  organization_id uuid not null references organizations(id) on delete cascade,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  blocked_at timestamptz not null default now(),
  primary key (organization_id, fingerprint)
);

alter table fingerprint_key_check enable row level security;
alter table blocked_family_names enable row level security;
revoke all on fingerprint_key_check, blocked_family_names from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- 2. Internal helpers (S2, R5). Granted to nobody.
-- ---------------------------------------------------------------------------------------------------

-- The key check (BR1.3, BR1.4). The one row is locked in share mode: it never changes after it is stored (only the
-- owner's replace command updates it, and waits for every holder), so loads and runs never wait for each other here and
-- meet only on the per-key lock of a fingerprint (BR2.5). With no row, two first uses take turns on a fixed transaction
-- lock and look again, so exactly one value is ever stored. A missing, malformed or different check value refuses with
-- FINGERPRINT_KEY_MISMATCH before the caller writes anything.
create or replace function platform_fingerprint_key_ensure(p_check_value text) returns void
language plpgsql security definer set search_path from current
as $$
declare
  v_stored text;
begin
  if p_check_value is null or p_check_value !~ '^[0-9a-f]{64}$' then
    perform platform_abort('conflict', 'FINGERPRINT_KEY_MISMATCH');
  end if;
  select k.check_value into v_stored from fingerprint_key_check k for share;
  if not found then
    perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|fingerprint-key-check', 0));
    select k.check_value into v_stored from fingerprint_key_check k for share;
    if not found then
      insert into fingerprint_key_check (check_value) values (p_check_value);
      return;
    end if;
  end if;
  if v_stored <> p_check_value then
    perform platform_abort('conflict', 'FINGERPRINT_KEY_MISMATCH');
  end if;
end $$;

-- The per-key lock of one fingerprint (BR2.5): one key derivation shared by the load and the run.
create or replace function platform_fingerprint_lock(p_fingerprint text) returns void
language plpgsql security definer set search_path from current
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|fingerprint|' || p_fingerprint, 0));
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 3. The load's key check (W1 step 3, BR2.1). Called once before the first row; the system load role only.
-- ---------------------------------------------------------------------------------------------------
create or replace function migration_load_key_check(p_check_value text) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_detail text;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  begin
    perform platform_fingerprint_key_ensure(p_check_value);
    return platform_result('success', null, null);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 4. The family load (W2; BR2.2, BR2.3, BR2.5). From 20261074, with the check value as a new input. The source key of a
--    family is 'u15:family:' plus the keyed fingerprint of its spreadsheet name; any other form is refused. After the
--    caller and input checks: the key check, then the per-key lock of the fingerprint (it replaces the source-key
--    lock, which guarded the same key), then the block. A blocked fingerprint creates nothing. Everything else is as
--    before. The old three-input form is dropped, so no call can skip the key check.
-- ---------------------------------------------------------------------------------------------------
drop function migration_load_family(text, uuid, jsonb);

create or replace function migration_load_family(
  p_source_key text, p_organization_id uuid, p_family jsonb, p_check_value text
) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_hash text;
  v_detail text;
  v_load migration_loads%rowtype;
  v_name text;
  v_parents jsonb;
  v_children jsonb;
  v_item jsonb;
  v_norm jsonb;
  v_list jsonb[] := '{}';
  v_emails text[] := '{}';
  v_email text;
  v_family uuid;
  v_id uuid;
  v_fingerprint text;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_source_key is null or p_source_key !~ '^u15:family:[0-9a-f]{64}$'
     or p_organization_id is null or p_family is null or jsonb_typeof(p_family) <> 'object'
     or not exists (select 1 from organizations o where o.id = p_organization_id) then
    return platform_result('validation', null, 'request_invalid');
  end if;
  v_hash := encode(sha256(convert_to(p_family::text, 'UTF8')), 'hex');
  v_fingerprint := substring(p_source_key from 12);

  begin
    perform platform_fingerprint_key_ensure(p_check_value);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
  perform platform_fingerprint_lock(v_fingerprint);
  if exists (select 1 from blocked_family_names b
              where b.organization_id = p_organization_id and b.fingerprint = v_fingerprint) then
    return platform_result('conflict', null, 'family_blocked');
  end if;

  select * into v_load from migration_loads where source_key = p_source_key;
  if found then
    if v_load.organization_id <> p_organization_id then
      return platform_result('conflict', null, 'idempotency_key_reused');
    end if;
    if v_load.payload_hash = v_hash then
      return platform_result('success', v_load.family_id, 'replayed');
    end if;
    return platform_result('conflict', v_load.family_id, 'idempotency_key_reused');
  end if;

  begin
    v_name := btrim(coalesce(p_family->>'display_name', ''));
    v_parents := coalesce(p_family->'parents', '[]'::jsonb);
    v_children := coalesce(p_family->'children', '[]'::jsonb);
    if jsonb_typeof(v_parents) <> 'array' or jsonb_typeof(v_children) <> 'array'
       or jsonb_array_length(v_parents) > 10 or jsonb_array_length(v_children) > 20 then
      perform platform_abort('validation', 'request_invalid');
    end if;
    if char_length(v_name) not between 1 and 200 then
      perform platform_field_invalid('display_name');
    end if;
    if jsonb_array_length(v_parents) = 0 then
      perform platform_field_invalid('parents', 'required');
    end if;
    for v_item in select value from jsonb_array_elements(v_parents) loop
      v_norm := directory_normalize_parent(v_item, 'parents', true);
      v_norm := v_norm || jsonb_strip_nulls(jsonb_build_object(
        'occupation', checklist_text(v_item->'occupation', 'parents.occupation', 100),
        'hobby', checklist_text(v_item->'hobby', 'parents.hobby', 200),
        'how_i_support', checklist_text(v_item->'how_i_support', 'parents.how_i_support', 500)));
      v_list := v_list || v_norm;
      v_emails := v_emails || (v_norm->>'email');
    end loop;
    for v_item in select value from jsonb_array_elements(v_children) loop
      if jsonb_typeof(v_item) <> 'object' or char_length(btrim(coalesce(v_item->>'display_name', ''))) not between 1 and 200 then
        perform platform_field_invalid('children.display_name');
      end if;
    end loop;

    perform directory_lock_addresses(v_emails);
    if (select count(distinct e) from unnest(v_emails) as e) <> cardinality(v_emails) then
      perform platform_abort('validation', 'EMAIL_UNAVAILABLE', jsonb_build_object('field', 'parents.email'));
    end if;
    foreach v_email in array v_emails loop
      if directory_address_taken(v_email, null, null) then
        perform platform_abort('validation', 'EMAIL_UNAVAILABLE', jsonb_build_object('field', 'parents.email'));
      end if;
    end loop;

    insert into families (organization_id, display_name) values (p_organization_id, v_name) returning id into v_family;
    foreach v_norm in array v_list loop
      insert into parents (organization_id, family_id, display_name)
      values (p_organization_id, v_family, v_norm->>'display_name') returning id into v_id;
      insert into parent_profiles (parent_id, organization_id, email_on_record, phone, residence,
                                   occupation, hobby, how_i_support)
      values (v_id, p_organization_id, v_norm->>'email', v_norm->>'phone', v_norm->>'residence',
              v_norm->>'occupation', v_norm->>'hobby', v_norm->>'how_i_support');
    end loop;
    for v_item in select value from jsonb_array_elements(v_children) loop
      insert into children (organization_id, family_id, display_name)
      values (p_organization_id, v_family, btrim(v_item->>'display_name'));
    end loop;
    insert into migration_loads (source_key, organization_id, family_id, payload_hash)
    values (p_source_key, p_organization_id, v_family, v_hash);
    perform platform_audit_write('family.added', 'family', v_family, p_organization_id, null, 'success', 'migration');
    return platform_result('success', v_family, null);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 5. The anonymise-or-delete run (W5; BR3.1 to BR3.3). From 20261079, with the check value and the fingerprint of the
--    archived family's current name as new inputs (the app server makes both; an archived family cannot be renamed).
--    After the checks of 20261079 and before any write: the key check. Right after the family row and before any duty
--    or place row: the per-key locks of the loaded-name and current-name fingerprints, ascending. Both are blocked
--    (duplicates add nothing), and the load record is deleted on both outcomes. Everything else is as before. The old
--    four-input forms are dropped, so no run can skip the block.
-- ---------------------------------------------------------------------------------------------------
drop function lifecycle_run(text, uuid, integer, boolean);
drop function lifecycle_run_core(text, uuid, integer, boolean);

create or replace function lifecycle_run_core(
  p_idempotency_key text, p_family_id uuid, p_expected_version integer, p_confirmed boolean,
  p_check_value text, p_current_fingerprint text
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
  v_steps jsonb;
  v_account uuid;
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
  v_fingerprint := encode(sha256(convert_to(
    concat_ws('|', p_family_id::text, p_expected_version::text, p_confirmed::text), 'UTF8')), 'hex');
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

    -- U4's step (BR41.8): the accounts, the parents and the memberships of the family are locked by ascending id.
    perform 1 from accounts a
     where a.id in (select p.account_id from parents p where p.family_id = p_family_id and p.account_id is not null)
     order by a.id for update;
    perform 1 from parents p where p.family_id = p_family_id order by p.id for update;
    perform 1 from group_memberships m
     where m.parent_id in (select p.id from parents p where p.family_id = p_family_id)
     order by m.id for update;

    v_accounts := lifecycle_subject_accounts('family', p_family_id);
    v_steps := lifecycle_removal_apply('family', p_family_id);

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

    -- The parents' sign-in accounts are deactivated through the account-status step (a super admin action). An
    -- account that is already deactivated is fine; any other refusal stops the whole run.
    for v_account in
      select p.account_id from parents p where p.family_id = p_family_id and p.account_id is not null order by p.account_id
    loop
      v_result := identity_set_account_status(
        left(p_idempotency_key, 100) || ':deactivate:' || v_account::text, v_account, 'deactivated');
      if v_result->>'state' <> 'success' and v_result->>'code' <> 'account_status_unchanged' then
        perform platform_abort('conflict', 'LIFECYCLE_BLOCKED',
          jsonb_build_object('deferred', true, 'blockers', jsonb_build_array('account_' || coalesce(v_result->>'code', 'refused'))));
      end if;
    end loop;

    -- Every invitation of the family goes, whatever its status.
    delete from invitations i
     where (i.scope_type = 'family' and i.scope_id = p_family_id)
        or i.target_id in (select p.id from parents p where p.family_id = p_family_id);

    delete from email_change_requests
     where account_id in (select p.account_id from parents p where p.family_id = p_family_id and p.account_id is not null);
    delete from parent_profiles where parent_id in (select p.id from parents p where p.family_id = p_family_id);
    delete from group_memberships where parent_id in (select p.id from parents p where p.family_id = p_family_id);
    delete from family_year_standings where family_id = p_family_id;
    -- BR3.3: the load record goes on both outcomes; only the blocked fingerprint remains of the row.
    delete from migration_loads where family_id = p_family_id;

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

    v_result := jsonb_build_object('outcome', v_outcome, 'audit_event_id', v_audit, 'steps', v_steps);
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
  p_check_value text, p_current_fingerprint text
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
                                 p_check_value, p_current_fingerprint);
  if v_result->>'state' = 'success' and v_result->>'code' is distinct from 'replayed' then
    perform notification_after_lifecycle(p_family_id, v_parents);
    foreach v_account in array v_accounts loop
      perform identity_bump_authorization_version(v_account);
    end loop;
  end if;
  return v_result;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 6. Function rights (S4). Every new or replaced function starts with no rights; the load functions go to the service
--    role only, the run to signed-in accounts (it checks its caller itself), the helpers to nobody.
-- ---------------------------------------------------------------------------------------------------
revoke all on function
  platform_fingerprint_key_ensure(text),
  platform_fingerprint_lock(text),
  migration_load_key_check(text),
  migration_load_family(text, uuid, jsonb, text),
  lifecycle_run_core(text, uuid, integer, boolean, text, text),
  lifecycle_run(text, uuid, integer, boolean, text, text)
  from public, anon, authenticated, service_role;
grant execute on function
  migration_load_key_check(text),
  migration_load_family(text, uuid, jsonb, text)
  to service_role;
grant execute on function
  lifecycle_run(text, uuid, integer, boolean, text, text)
  to authenticated;

commit;
