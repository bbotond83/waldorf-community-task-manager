begin;

-- ---------------------------------------------------------------------------------------------------
-- U2 of the data safety work, part FR5: a removed member's sign-in address is erased, not kept for ever. Forward-only:
-- nothing already applied is edited; each changed function is replaced here, starting from its latest body
-- (directory_removal_apply, directory_address_taken and the five super-admin address callers from 20261049;
-- parent_remove from 20261079; lifecycle_run_core from 20261081).
--   1. A family removal keeps one link per member with a sign-in account (removed_member_accounts) before the parent's
--      link is cut, so a restore can give the same account back and the later run knows whose address to erase.
--   2. Erasing an account (identity_erase_account) puts a placeholder address on it, keeps it deactivated and writes
--      one pending erasure row; the server then deletes the sign-in user and reports done or failed (BR5.1 to BR5.4).
--      The run erases the kept accounts on both outcomes; a parent removed alone is erased at once (BR5.2).
--   3. The shared address check learns two steps (BR4.3, BR5.5, BR5.8): an address held by a kept link is free only
--      for that link's own parent in an active family, and an address whose erasure is pending is refused. A super
--      admin is told which; everyone else gets the same EMAIL_UNAVAILABLE as today.
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- 1. Tables. Row-level security on with no policy and no rights: only the functions below reach them.
-- ---------------------------------------------------------------------------------------------------
create table removed_member_accounts (
  parent_id uuid primary key references parents (id) on delete cascade,
  account_id uuid not null unique references accounts (id),
  family_id uuid not null references families (id) on delete cascade,
  organization_id uuid not null references organizations (id) on delete cascade,
  removed_at timestamptz not null default now()
);
create index removed_member_accounts_family on removed_member_accounts (family_id);
alter table removed_member_accounts enable row level security;

create table sign_in_erasures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations (id) on delete cascade,
  account_id uuid not null unique references accounts (id),
  reason text not null check (reason in ('family_anonymised', 'family_deleted', 'parent_removed', 'account_replaced')),
  created_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0),
  last_attempt_at timestamptz,
  last_failure text check (last_failure in ('unavailable', 'rejected')),
  last_status integer
);
create index sign_in_erasures_organization on sign_in_erasures (organization_id, created_at);
alter table sign_in_erasures enable row level security;

revoke all on removed_member_accounts, sign_in_erasures from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- 2. Erasing one account (BR5.1, BR5.6). The caller holds the account's row lock. The account row stays, because
--    history points at it, but its address becomes a placeholder that matches nobody; the sign-in user still holds the
--    real address until the server deletes it, and the pending erasure row says so. Returns the erasure id; a second
--    call for an account whose erasure is still pending returns the same one.
-- ---------------------------------------------------------------------------------------------------
create or replace function identity_erase_account(p_account_id uuid, p_reason text) returns uuid
language plpgsql security definer set search_path from current
as $$
declare
  v_id uuid;
begin
  update accounts
     set email = 'erased-' || p_account_id::text || '@erased.invalid', status = 'deactivated'
   where id = p_account_id;
  if not found then
    return null;
  end if;
  perform identity_bump_authorization_version(p_account_id);
  delete from email_change_requests where account_id = p_account_id;
  insert into sign_in_erasures (organization_id, account_id, reason)
  select a.organization_id, a.id, p_reason from accounts a where a.id = p_account_id
  on conflict (account_id) do nothing
  returning id into v_id;
  if v_id is null then
    select e.id into v_id from sign_in_erasures e where e.account_id = p_account_id;
  end if;
  return v_id;
end $$;

-- The erasure list of an answer: erasure and sign-in user ids only, never an address.
create or replace function identity_erasure_list(p_accounts uuid[]) returns jsonb
language sql stable security definer set search_path from current
as $$
  select coalesce(jsonb_agg(jsonb_build_object('erasure_id', e.id, 'user_id', e.account_id) order by e.account_id),
                  '[]'::jsonb)
    from sign_in_erasures e
   where e.account_id = any (coalesce(p_accounts, '{}'::uuid[]))
$$;

-- ---------------------------------------------------------------------------------------------------
-- 3. The directory steps of a removal (from 20261049). A family removal keeps a link per member with an account before
--    the link is cut (BR4.1). A parent removed alone is erased at once, and every invitation of the parent is deleted;
--    no link is kept (BR5.2).
-- ---------------------------------------------------------------------------------------------------
create or replace function directory_removal_apply(p_subject_kind text, p_subject_id uuid) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_parent parents%rowtype;
  v_family uuid;
  v_ids uuid[];
  v_accounts uuid[];
  v_id uuid;
  v_account uuid;
  v_count integer := 0;
begin
  if p_subject_kind = 'parent' then
    select * into v_parent from parents where id = p_subject_id;
    if not found or v_parent.status <> 'active' then
      return jsonb_build_object('to_clear', 0, 'to_flag', 0);
    end if;
    v_family := v_parent.family_id;
  elsif p_subject_kind = 'family' then
    v_family := p_subject_id;
  else
    return jsonb_build_object('to_clear', 0, 'to_flag', 0);
  end if;

  -- Family row first, then the accounts ascending, then the parents ascending.
  perform 1 from families f where f.id = v_family for update;
  if p_subject_kind = 'parent' then
    select array_agg(p.account_id order by p.account_id) filter (where p.account_id is not null), array[p.id]
      into v_accounts, v_ids from parents p where p.id = p_subject_id group by p.id;
    if (select count(*) from parents p where p.family_id = v_family and p.status = 'active') <= 1 then
      perform platform_abort('conflict', 'PARENT_LAST_IN_FAMILY');
    end if;
  else
    select coalesce(array_agg(p.account_id order by p.account_id) filter (where p.account_id is not null), '{}'),
           coalesce(array_agg(p.id order by p.id), '{}')
      into v_accounts, v_ids from parents p where p.family_id = v_family and p.status = 'active';
  end if;
  perform 1 from accounts a where a.id = any (coalesce(v_accounts, '{}')) order by a.id for update;
  perform 1 from parents p where p.id = any (coalesce(v_ids, '{}')) order by p.id for update;

  if p_subject_kind = 'family' then
    -- BR4.1: one kept link per member with an account, written before the link is cut.
    insert into removed_member_accounts (parent_id, account_id, family_id, organization_id)
    select p.id, p.account_id, p.family_id, p.organization_id
      from parents p
     where p.id = any (coalesce(v_ids, '{}')) and p.account_id is not null
    on conflict do nothing;
  end if;

  foreach v_id in array coalesce(v_ids, '{}') loop
    v_account := directory_remove_parent_core(v_id);
    if p_subject_kind = 'parent' then
      -- BR5.2: the parent's own sign-in address goes at once; no link is kept and no name is blocked.
      if v_account is not null then
        perform identity_erase_account(v_account, 'parent_removed');
      end if;
      delete from invitations where target_id = v_id;
    end if;
    v_count := v_count + 1;
  end loop;
  if p_subject_kind = 'family' then
    update children set status = 'archived' where family_id = v_family and status <> 'archived';
    update families set status = 'archived', archived_at = now() where id = v_family and status <> 'archived';
  end if;
  return jsonb_build_object('to_clear', v_count, 'to_flag', 0);
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 4. A parent removed on their own (from 20261079). The answer also carries the erasure list, so the server can delete
--    the sign-in user after the commit.
-- ---------------------------------------------------------------------------------------------------
create or replace function parent_remove(p_idempotency_key text, p_parent_id uuid, p_expected_version integer)
returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  c_operation constant text := 'parent.remove';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_parent parents%rowtype;
  v_refusal text;
  v_accounts uuid[];
  v_groups jsonb;
  v_steps jsonb;
  v_audit uuid;
  v_result jsonb;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  if not lifecycle_lock_standing(v_org, 'parent', p_parent_id) then
    return platform_result('denied', null, 'session_inactive');
  end if;
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', p_parent_id::text, p_expected_version::text), 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed')
      || lifecycle_stored_result_details(c_operation, p_idempotency_key);
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  begin
    if not coalesce(has_super_scope(v_org), false) then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if p_parent_id is null or p_expected_version is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    select * into v_parent from parents where id = p_parent_id and organization_id = v_org;
    if not found then
      perform platform_abort('validation', 'parent_not_found');
    end if;
    v_refusal := lifecycle_removal_refusal('parent', p_parent_id, v_org);
    if v_refusal is not null then
      perform platform_abort('conflict', v_refusal);
    end if;

    -- BR4.1 to BR4.3: the family row in the no-key-update mode, then every duty ascending and every place ascending.
    perform 1 from families f where f.id = v_parent.family_id for no key update;
    perform lifecycle_lock_duties_and_places(v_parent.family_id, false);
    -- Read again under the family lock: a removal that committed while this one waited has cleared the link.
    select * into v_parent from parents where id = p_parent_id;
    if v_parent.account_id is not null then
      perform 1 from accounts a where a.id = v_parent.account_id for update;
    end if;
    select * into v_parent from parents where id = p_parent_id for no key update;
    if not found or v_parent.version <> p_expected_version or v_parent.status <> 'active' then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    if (select count(*) from parents p where p.family_id = v_parent.family_id and p.status = 'active') <= 1 then
      perform platform_abort('conflict', 'PARENT_LAST_IN_FAMILY');
    end if;

    v_accounts := lifecycle_subject_accounts('parent', p_parent_id);
    v_groups := working_groups_sole_coordinator_groups('parent', p_parent_id);
    v_steps := lifecycle_removal_apply('parent', p_parent_id);
    -- After the steps: the events step finds typed role names by the stored name.
    update parents set display_name = 'Anonimizált szülő' where id = p_parent_id;
    v_audit := platform_audit_write('lifecycle.parent_removed', 'parent', p_parent_id, v_org, null, 'success',
                                    lifecycle_audit_details(v_steps, cardinality(v_accounts)));

    v_result := jsonb_build_object(
      'account_id', v_accounts[1], 'ended_account_ids', to_jsonb(v_accounts), 'steps', v_steps,
      'groups_left_without_coordinator', v_groups, 'audit_event_id', v_audit,
      'erasures', identity_erasure_list(v_accounts));
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_parent_id);
    perform lifecycle_store_result_details(c_operation, p_idempotency_key, v_result);
    return platform_result('success', p_parent_id, null) || v_result;
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 5. The anonymise-or-delete run (from 20261081). The accounts to erase are the family's kept links, and, as a guard,
--    any parent still linked (an archived family normally has none). The old deactivation loop over the parent links
--    is gone: a kept account was deactivated at the removal. After the outcome is decided each account is erased with
--    that outcome as the reason and its kept link is deleted; the answer carries the erasure list (BR5.1).
-- ---------------------------------------------------------------------------------------------------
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

    -- BR5.1: the accounts to erase are the kept links and any parent still linked.
    select coalesce(array_agg(distinct x.account_id order by x.account_id), '{}'::uuid[]) into v_erase
      from (select k.account_id from removed_member_accounts k where k.family_id = p_family_id
            union
            select p.account_id from parents p where p.family_id = p_family_id and p.account_id is not null) x;

    -- U4's step (BR41.8): the accounts, the parents and the memberships of the family are locked by ascending id.
    perform 1 from accounts a where a.id = any (v_erase) order by a.id for update;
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

-- ---------------------------------------------------------------------------------------------------
-- 6. The pending erasures (BR5.3, BR5.4, BR5.7). The list and the retry are for a super admin of the community; the
--    two answers about the sign-in user's deletion are for the server's admin access only.
-- ---------------------------------------------------------------------------------------------------

-- The community's pending erasures: reason, date, tries and the last failure. No address, name or family.
create or replace function erasure_list() returns jsonb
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
  return platform_result('success', null, null) || jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'erasure_id', e.id, 'reason', e.reason, 'created_at', e.created_at, 'attempts', e.attempts,
             'last_attempt_at', e.last_attempt_at, 'last_failure', e.last_failure, 'last_status', e.last_status)
           order by e.created_at, e.id)
      from sign_in_erasures e
     where e.organization_id = v_org), '[]'::jsonb));
end $$;

-- A retry starts: answers the sign-in user to delete while the erasure is pending, else done. Another community's
-- erasure answers exactly like a missing one.
create or replace function erasure_retry_start(p_idempotency_key text, p_erasure_id uuid) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'erasure.retry';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_erasure sign_in_erasures%rowtype;
  v_result jsonb;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(coalesce(p_erasure_id::text, ''), 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed')
      || lifecycle_stored_result_details(c_operation, p_idempotency_key);
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  begin
    if not coalesce(has_super_scope(v_org), false) then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if p_erasure_id is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    select * into v_erasure from sign_in_erasures where id = p_erasure_id and organization_id = v_org for update;
    if found then
      v_result := jsonb_build_object('user_id', v_erasure.account_id, 'done', false);
    else
      v_result := jsonb_build_object('done', true);
    end if;
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_erasure_id);
    perform lifecycle_store_result_details(c_operation, p_idempotency_key, v_result);
    return platform_result('success', p_erasure_id, case when v_result->>'done' = 'true' then 'done' end) || v_result;
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- The sign-in user is gone: the erasure row goes, and so do the sign-in service's log rows about that user, which hold
-- the address (code-summary.md, Step 4). A missing row answers done, so a late or repeated answer changes nothing.
create or replace function erasure_done(p_erasure_id uuid) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_erasure sign_in_erasures%rowtype;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  select * into v_erasure from sign_in_erasures where id = p_erasure_id for update;
  if not found then
    return platform_result('success', p_erasure_id, 'done');
  end if;
  delete from auth.audit_log_entries
   where payload->>'actor_id' = v_erasure.account_id::text
      or payload->'traits'->>'user_id' = v_erasure.account_id::text;
  delete from sign_in_erasures where id = p_erasure_id;
  return platform_result('success', p_erasure_id, null);
end $$;

-- The deletion failed: one more try, its time, the failure kind and the service's status. A missing row answers done.
create or replace function erasure_failed(p_erasure_id uuid, p_kind text, p_status integer) returns jsonb
language plpgsql security definer set search_path from current
as $$
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_kind is null or p_kind not in ('unavailable', 'rejected') then
    return platform_result('validation', null, 'request_invalid');
  end if;
  perform 1 from sign_in_erasures where id = p_erasure_id for update;
  if not found then
    return platform_result('success', p_erasure_id, 'done');
  end if;
  update sign_in_erasures
     set attempts = attempts + 1, last_attempt_at = now(), last_failure = p_kind, last_status = p_status
   where id = p_erasure_id;
  return platform_result('success', p_erasure_id, null);
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 7. The shared address check (from 20261049), with two new steps in this order (BR4.3, BR5.5, BR5.8):
--    a. an address held by a kept link is free only for that link's own parent while its family is active again;
--    b. an address whose sign-in user is waiting for its erasure is refused.
--    Then the checks of today. Returns which step matched, or null when the address is free.
-- ---------------------------------------------------------------------------------------------------
create or replace function directory_address_refusal(p_email text, p_except_account uuid, p_except_parent uuid)
returns text
language plpgsql stable security definer set search_path from current
as $$
declare
  v_kept removed_member_accounts%rowtype;
  v_reused uuid;
begin
  select k.* into v_kept
    from removed_member_accounts k join accounts a on a.id = k.account_id
   where a.email = p_email and k.account_id is distinct from p_except_account
   limit 1;
  if found then
    if v_kept.parent_id is not distinct from p_except_parent and exists (
         select 1 from parents p join families f on f.id = p.family_id
          where p.id = v_kept.parent_id and p.status = 'active' and f.status = 'active') then
      v_reused := v_kept.account_id;
    else
      return 'EMAIL_HELD_BY_REMOVED_FAMILY';
    end if;
  end if;
  if exists (select 1 from sign_in_erasures e join auth.users u on u.id = e.account_id
              where lower(u.email) = p_email and e.account_id is distinct from p_except_account) then
    return 'EMAIL_ERASURE_PENDING';
  end if;
  if exists (select 1 from accounts a
              where a.email = p_email and a.id is distinct from p_except_account and a.id is distinct from v_reused)
     or exists (select 1 from auth.users u
                 where lower(u.email) = p_email and u.id is distinct from p_except_account
                   and u.id is distinct from v_reused)
     or exists (select 1 from parent_profiles pp
                 where pp.email_on_record = p_email and pp.parent_id is distinct from p_except_parent)
     or exists (select 1 from invitations i
                 where i.email = p_email and i.target_id is distinct from p_except_parent
                   and (i.status = 'accepting' or (i.status = 'pending' and i.expires_at > now()))) then
    return 'EMAIL_UNAVAILABLE';
  end if;
  return null;
end $$;

create or replace function directory_address_taken(p_email text, p_except_account uuid, p_except_parent uuid)
returns boolean
language sql stable security definer set search_path from current
as $$
  select directory_address_refusal(p_email, p_except_account, p_except_parent) is not null
$$;

-- The refusal code this caller is told: a super admin of the caller's community learns which new step matched;
-- everyone else gets EMAIL_UNAVAILABLE, whichever table matched (NFR1.4).
create or replace function directory_address_answer(p_email text, p_except_account uuid, p_except_parent uuid)
returns text
language plpgsql stable security definer set search_path from current
as $$
declare
  v_code text;
begin
  v_code := coalesce(directory_address_refusal(p_email, p_except_account, p_except_parent), 'EMAIL_UNAVAILABLE');
  if v_code in ('EMAIL_HELD_BY_REMOVED_FAMILY', 'EMAIL_ERASURE_PENDING')
     and coalesce(has_super_scope(identity_actor_organization()), false) then
    return v_code;
  end if;
  return 'EMAIL_UNAVAILABLE';
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 8. The callers a super admin can reach (from 20261049). Only the refusal line changes: the code comes from
--    directory_address_answer. The other callers (the own-address change, the own profile and the load) keep
--    directory_address_taken and EMAIL_UNAVAILABLE, which is already the answer they must give (BR5.8).
-- ---------------------------------------------------------------------------------------------------
create or replace function family_add(p_idempotency_key text, p_family jsonb) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'family.add';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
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
  v_ids uuid[] := '{}';
  v_index integer := 0;
  v_child text;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(coalesce(p_family::text, ''), 'UTF8')), 'hex');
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
    if p_family is null or jsonb_typeof(p_family) <> 'object' then
      perform platform_abort('validation', 'request_invalid');
    end if;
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
      v_norm := directory_normalize_parent(v_item, 'parents', false);
      v_list := v_list || v_norm;
      v_emails := v_emails || (v_norm->>'email');
    end loop;
    for v_item in select value from jsonb_array_elements(v_children) loop
      if jsonb_typeof(v_item) <> 'object' or char_length(btrim(coalesce(v_item->>'display_name', ''))) not between 1 and 200 then
        perform platform_field_invalid('children.display_name');
      end if;
    end loop;

    -- The address locks come before any row lock; two equal addresses in one payload are one taken address.
    perform directory_lock_addresses(v_emails);
    if (select count(distinct e) from unnest(v_emails) as e) <> cardinality(v_emails) then
      perform platform_abort('validation', 'EMAIL_UNAVAILABLE', jsonb_build_object('field', 'parents.email'));
    end if;
    foreach v_email in array v_emails loop
      if directory_address_taken(v_email, null, null) then
        perform platform_abort('validation', directory_address_answer(v_email, null, null),
                               jsonb_build_object('field', 'parents.email'));
      end if;
    end loop;

    insert into families (organization_id, display_name) values (v_org, v_name) returning id into v_family;
    foreach v_norm in array v_list loop
      insert into parents (organization_id, family_id, display_name)
      values (v_org, v_family, v_norm->>'display_name') returning id into v_id;
      insert into parent_profiles (parent_id, organization_id, email_on_record, phone)
      values (v_id, v_org, v_norm->>'email', v_norm->>'phone');
      v_ids := v_ids || v_id;
      perform platform_audit_write('parent.added', 'parent', v_id, v_org, null, 'success', null);
    end loop;
    for v_item in select value from jsonb_array_elements(v_children) loop
      insert into children (organization_id, family_id, display_name)
      values (v_org, v_family, btrim(v_item->>'display_name'));
    end loop;
    perform platform_audit_write('family.added', 'family', v_family, v_org, null, 'success', null);
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_family);
    return platform_result('success', v_family, null) || jsonb_build_object('parent_ids', to_jsonb(v_ids));
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- One more parent for an existing family. The family's version is the screen's version: an outdated page is refused.
create or replace function parent_add(p_idempotency_key text, p_family_id uuid, p_expected_version integer, p_parent jsonb)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'parent.add';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_norm jsonb;
  v_family families%rowtype;
  v_id uuid;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(
    concat_ws('|', p_family_id::text, p_expected_version::text, coalesce(p_parent::text, '')), 'UTF8')), 'hex');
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
    if p_family_id is null or p_expected_version is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    v_norm := directory_normalize_parent(p_parent, 'parent', false);
    perform directory_lock_addresses(array[v_norm->>'email']);
    -- A family of another community answers like a missing one.
    select * into v_family from families where id = p_family_id and organization_id = v_org for update;
    if not found then
      perform platform_abort('validation', 'family_not_found');
    end if;
    if v_family.version <> p_expected_version or v_family.status <> 'active' then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    if (select count(*) from parents p where p.family_id = p_family_id and p.status = 'active') >= 10 then
      perform platform_abort('validation', 'request_invalid');
    end if;
    if directory_address_taken(v_norm->>'email', null, null) then
      perform platform_abort('validation', directory_address_answer(v_norm->>'email', null, null),
                             jsonb_build_object('field', 'parent.email'));
    end if;
    insert into parents (organization_id, family_id, display_name)
    values (v_org, p_family_id, v_norm->>'display_name') returning id into v_id;
    insert into parent_profiles (parent_id, organization_id, email_on_record, phone)
    values (v_id, v_org, v_norm->>'email', v_norm->>'phone');
    update families set updated_at = now() where id = p_family_id;
    perform platform_audit_write('parent.added', 'parent', v_id, v_org, null, 'success', null);
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_id);
    return platform_result('success', v_id, null)
      || jsonb_build_object('family_version', (select f.version from families f where f.id = p_family_id));
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- Editing a parent (BR35.4): the full name, the phone and, while there is no account, the email on record. The
-- profile fields and the sharing choice are the parent's own and are not editable here. Absent keys stay.
create or replace function parent_edit(p_idempotency_key text, p_parent_id uuid, p_expected_version integer, p_fields jsonb)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'parent.edit';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_parent parents%rowtype;
  v_profile parent_profiles%rowtype;
  v_new_email text;
  v_name text;
  v_phone text;
  v_email text;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(
    concat_ws('|', p_parent_id::text, p_expected_version::text, coalesce(p_fields::text, '')), 'UTF8')), 'hex');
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
    if p_parent_id is null or p_expected_version is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
      perform platform_abort('validation', 'request_invalid');
    end if;
    select * into v_parent from parents where id = p_parent_id and organization_id = v_org;
    if not found then
      perform platform_abort('validation', 'parent_not_found');
    end if;
    if p_fields ? 'email' then
      v_new_email := lower(btrim(coalesce(p_fields->>'email', '')));
      if v_new_email = '' or char_length(v_new_email) > 254
         or v_new_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
        perform platform_abort('validation', 'EMAIL_INVALID', jsonb_build_object('field', 'email'));
      end if;
    end if;
    perform directory_lock_addresses(array[v_new_email]);
    perform 1 from families f where f.id = v_parent.family_id for update;
    if v_parent.account_id is not null then
      perform 1 from accounts a where a.id = v_parent.account_id for update;
    end if;
    select * into v_parent from parents where id = p_parent_id for update;
    if v_parent.version <> p_expected_version or v_parent.status <> 'active' then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    perform directory_ensure_profile(p_parent_id);
    select * into v_profile from parent_profiles where parent_id = p_parent_id for update;

    v_name := v_parent.display_name;
    if p_fields ? 'display_name' then
      v_name := btrim(coalesce(p_fields->>'display_name', ''));
      if char_length(v_name) not between 1 and 200 then
        perform platform_field_invalid('display_name');
      end if;
    end if;
    v_phone := v_profile.phone;
    if p_fields ? 'phone' then
      v_phone := nullif(btrim(coalesce(p_fields->>'phone', '')), '');
      if v_phone is not null and v_phone !~ '^[0-9 +-]{6,20}$' then
        perform platform_field_invalid('phone');
      end if;
    end if;
    v_email := v_profile.email_on_record;
    if v_new_email is not null and v_new_email is distinct from v_profile.email_on_record then
      -- Once an account is linked, the email changes only through the parent's own request (BR35.4).
      if v_parent.account_id is not null then
        perform platform_abort('denied', 'authorization_denied', jsonb_build_object('field', 'email'));
      end if;
      if directory_address_taken(v_new_email, null, p_parent_id) then
        perform platform_abort('validation', directory_address_answer(v_new_email, null, p_parent_id),
                               jsonb_build_object('field', 'email'));
      end if;
      v_email := v_new_email;
    end if;

    update parents set display_name = v_name where id = p_parent_id;
    update parent_profiles set email_on_record = v_email, phone = v_phone where parent_id = p_parent_id;
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_parent_id);
    return platform_result('success', p_parent_id, null)
      || jsonb_build_object('version', (select p.version from parents p where p.id = p_parent_id));
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- Sends an invitation to a parent without an account (W8; BR37.1). The server makes the token and its hash and sends
-- the mail after the commit; an open invitation of the parent is replaced.
create or replace function invitation_send(
  p_idempotency_key text, p_parent_id uuid, p_token_hash text, p_email_hash text
) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'invitation.send';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_parent parents%rowtype;
  v_email text;
  v_family_status text;
  v_old uuid;
  v_id uuid;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(p_parent_id::text, 'UTF8')), 'hex');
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
    if p_parent_id is null or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
       or p_email_hash is null or p_email_hash !~ '^[a-f0-9]{64}$' then
      perform platform_abort('validation', 'request_invalid');
    end if;
    select * into v_parent from parents where id = p_parent_id and organization_id = v_org;
    if not found then
      perform platform_abort('validation', 'parent_not_found');
    end if;
    select pp.email_on_record into v_email from parent_profiles pp where pp.parent_id = p_parent_id;
    if v_email is null then
      perform platform_abort('validation', 'EMAIL_INVALID', jsonb_build_object('field', 'email'));
    end if;

    perform directory_lock_addresses(array[v_email]);
    perform 1 from families f where f.id = v_parent.family_id for update;
    select * into v_parent from parents where id = p_parent_id for update;
    select f.status into v_family_status from families f where f.id = v_parent.family_id;
    if v_parent.status <> 'active' or v_family_status <> 'active' then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    if v_parent.account_id is not null then
      perform platform_abort('conflict', 'PARENT_HAS_ACCOUNT');
    end if;
    select pp.email_on_record into v_email from parent_profiles pp where pp.parent_id = p_parent_id;
    if v_email is null then
      perform platform_abort('validation', 'EMAIL_INVALID', jsonb_build_object('field', 'email'));
    end if;
    if directory_address_taken(v_email, null, p_parent_id) then
      perform platform_abort('validation', directory_address_answer(v_email, null, p_parent_id),
                             jsonb_build_object('field', 'email'));
    end if;

    perform invitation_release_stale();
    perform 1 from invitations i where i.target_id = p_parent_id order by i.id for update;
    if exists (select 1 from invitations i where i.target_id = p_parent_id and i.status = 'accepting') then
      perform platform_abort('conflict', 'INVITATION_BUSY');
    end if;
    select i.id into v_old from invitations i where i.target_id = p_parent_id and i.status = 'pending';
    perform email_send_register('invitation', p_email_hash);
    update invitations set status = 'replaced' where target_id = p_parent_id and status = 'pending';
    insert into invitations (email, role, scope_type, scope_id, organization_id, target_id, token_hash,
                             created_by_account_id, replaces_invitation_id)
    values (v_email, 'parent', 'family', v_parent.family_id, v_org, p_parent_id, p_token_hash,
            platform_actor_account(), v_old)
    returning id into v_id;
    perform platform_audit_write('invitation.sent', 'invitation', v_id, v_org, null, 'success', null);
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_id);
    return platform_result('success', v_id, null);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- The records save function (BR35.2 to BR35.4): the body of 20261049 with the address refusal code from
-- directory_address_answer.
create or replace function directory_save(p_idempotency_key text, p_family jsonb) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'directory.save';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_creating boolean;
  v_family families%rowtype;
  v_family_id uuid;
  v_expected integer;
  v_name text;
  v_parents jsonb;
  v_children jsonb;
  v_item jsonb;
  v_contact jsonb;
  v_id uuid;
  v_parent parents%rowtype;
  v_child children%rowtype;
  v_text text;
  v_email text;
  v_phone text;
  v_has_contact boolean;
  v_link boolean;
  v_account uuid;
  v_addresses text[];
  v_stored_email text;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(coalesce(p_family::text, ''), 'UTF8')), 'hex');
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
    if p_family is null or jsonb_typeof(p_family) <> 'object' then
      perform platform_abort('validation', 'request_invalid');
    end if;
    v_name := btrim(coalesce(p_family->>'display_name', ''));
    v_parents := coalesce(p_family->'parents', '[]'::jsonb);
    v_children := coalesce(p_family->'children', '[]'::jsonb);
    if jsonb_typeof(v_parents) <> 'array' or jsonb_typeof(v_children) <> 'array'
       or jsonb_array_length(v_parents) > 10 or jsonb_array_length(v_children) > 20 then
      perform platform_abort('validation', 'request_invalid');
    end if;

    -- Every address of the payload is locked first, in ascending key order (NFR5.6).
    select coalesce(array_agg(lower(btrim(x->'contact'->>'email'))), '{}') into v_addresses
      from jsonb_array_elements(v_parents) as x
     where jsonb_typeof(x) = 'object' and jsonb_typeof(x->'contact') = 'object';
    perform directory_lock_addresses(v_addresses);

    v_creating := p_family->'family_id' is null or jsonb_typeof(p_family->'family_id') = 'null';
    if not v_creating then
      v_family_id := platform_try_uuid(p_family->>'family_id');
      if v_family_id is null then
        perform platform_field_invalid('family_id');
      end if;
      -- A family of another organization answers exactly like a missing one.
      select * into v_family from families where id = v_family_id and organization_id = v_org for update;
      if not found then
        perform platform_abort('validation', 'family_not_found');
      end if;
      if v_family.status = 'archived' then
        perform platform_field_invalid('family_id', 'archived');
      end if;
      v_expected := platform_try_integer(p_family->>'expected_version');
      if v_expected is null then
        perform platform_field_invalid('expected_version');
      end if;
      if v_expected <> v_family.version then
        perform platform_abort('conflict', 'VERSION_CONFLICT');
      end if;
    end if;
    if char_length(v_name) not between 1 and 200 then
      perform platform_field_invalid('display_name');
    end if;

    if v_creating then
      insert into families (organization_id, display_name) values (v_org, v_name) returning id into v_family_id;
    else
      update families set display_name = v_name where id = v_family_id;
    end if;

    for v_item in select value from jsonb_array_elements(v_parents) loop
      if jsonb_typeof(v_item) <> 'object' then
        perform platform_field_invalid('parents');
      end if;
      v_id := null;
      v_parent := null;
      if v_item->'id' is not null and jsonb_typeof(v_item->'id') <> 'null' then
        v_id := platform_try_uuid(v_item->>'id');
        if v_id is null then
          perform platform_field_invalid('parents.id');
        end if;
        select * into v_parent from parents
         where id = v_id and family_id = v_family_id and organization_id = v_org for update;
        if not found then
          perform platform_field_invalid('parents.id', 'parent_not_found');
        end if;
        v_expected := platform_try_integer(v_item->>'expected_version');
        if v_expected is null then
          perform platform_field_invalid('parents.expected_version');
        end if;
        if v_expected <> v_parent.version then
          perform platform_abort('conflict', 'VERSION_CONFLICT');
        end if;
      end if;
      v_text := btrim(coalesce(v_item->>'display_name', ''));
      if char_length(v_text) not between 1 and 200 then
        perform platform_field_invalid('parents.display_name');
      end if;
      v_has_contact := false;
      if v_item->'contact' is not null and jsonb_typeof(v_item->'contact') <> 'null' then
        v_contact := v_item->'contact';
        if jsonb_typeof(v_contact) <> 'object' then
          perform platform_field_invalid('parents.contact');
        end if;
        v_has_contact := true;
        v_email := nullif(lower(btrim(coalesce(v_contact->>'email', ''))), '');
        v_phone := nullif(btrim(coalesce(v_contact->>'phone', '')), '');
        if v_email is not null and (char_length(v_email) > 254
           or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$') then
          perform platform_field_invalid('parents.contact.email');
        end if;
        if v_phone is not null and v_phone !~ '^[0-9 +-]{6,20}$' then
          perform platform_field_invalid('parents.contact.phone');
        end if;
      end if;
      -- Linking or unlinking a sign-in account (BR30.3).
      v_link := v_item->'account_id' is not null;
      v_account := null;
      if v_link and jsonb_typeof(v_item->'account_id') <> 'null' then
        v_account := platform_try_uuid(v_item->>'account_id');
        if v_account is null then
          perform platform_field_invalid('parents.account_id');
        end if;
        if not exists (select 1 from accounts a where a.id = v_account and a.organization_id = v_org) then
          perform platform_field_invalid('parents.account_id', 'account_not_found');
        end if;
      end if;
      -- The email on record: free, and not changed behind an account's back (BR35.3, BR35.4).
      if v_has_contact and v_email is not null then
        v_stored_email := null;
        if v_id is not null then
          select pp.email_on_record into v_stored_email from parent_profiles pp where pp.parent_id = v_id;
        end if;
        if v_email is distinct from v_stored_email then
          if v_parent.account_id is not null then
            perform platform_abort('denied', 'authorization_denied', jsonb_build_object('field', 'parents.contact.email'));
          end if;
          if directory_address_taken(v_email, null, v_id) then
            perform platform_abort('validation', directory_address_answer(v_email, null, v_id),
                                   jsonb_build_object('field', 'parents.contact.email'));
          end if;
        end if;
      end if;
      begin
        if v_id is null then
          insert into parents (organization_id, family_id, display_name, account_id)
          values (v_org, v_family_id, v_text, v_account)
          returning id into v_id;
        else
          update parents
             set display_name = v_text,
                 account_id = case when v_link then v_account else account_id end
           where id = v_id;
        end if;
      exception when unique_violation then
        perform platform_abort('conflict', 'ACCOUNT_ALREADY_LINKED');
      end;
      perform directory_ensure_profile(v_id);
      if v_has_contact then
        update parent_profiles set email_on_record = v_email, phone = v_phone where parent_id = v_id;
      end if;
      if v_link and v_account is distinct from v_parent.account_id then
        perform directory_unshare(v_id);
      end if;
    end loop;

    for v_item in select value from jsonb_array_elements(v_children) loop
      if jsonb_typeof(v_item) <> 'object' then
        perform platform_field_invalid('children');
      end if;
      v_id := null;
      v_child := null;
      if v_item->'id' is not null and jsonb_typeof(v_item->'id') <> 'null' then
        v_id := platform_try_uuid(v_item->>'id');
        if v_id is null then
          perform platform_field_invalid('children.id');
        end if;
        select * into v_child from children
         where id = v_id and family_id = v_family_id and organization_id = v_org for update;
        if not found then
          perform platform_field_invalid('children.id', 'child_not_found');
        end if;
        v_expected := platform_try_integer(v_item->>'expected_version');
        if v_expected is null then
          perform platform_field_invalid('children.expected_version');
        end if;
        if v_expected <> v_child.version then
          perform platform_abort('conflict', 'VERSION_CONFLICT');
        end if;
        if v_child.status = 'archived' then
          perform platform_field_invalid('children.id', 'archived');
        end if;
      end if;
      v_text := btrim(coalesce(v_item->>'display_name', ''));
      if char_length(v_text) not between 1 and 200 then
        perform platform_field_invalid('children.display_name');
      end if;
      if v_id is null then
        insert into children (organization_id, family_id, display_name) values (v_org, v_family_id, v_text);
      else
        update children set display_name = v_text where id = v_id;
      end if;
    end loop;

    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_family_id);
    return platform_result('success', v_family_id, null)
      || jsonb_build_object('version', (select f.version from families f where f.id = v_family_id));
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 9. Function rights (S4). Every new or replaced function starts with no rights; the list and the retry go to
--    signed-in accounts (they check their caller themselves), the two deletion answers to the service role only, the
--    helpers to nobody.
-- ---------------------------------------------------------------------------------------------------
revoke all on function
  identity_erase_account(uuid, text),
  identity_erasure_list(uuid[]),
  directory_removal_apply(text, uuid),
  parent_remove(text, uuid, integer),
  lifecycle_run_core(text, uuid, integer, boolean, text, text),
  erasure_list(),
  erasure_retry_start(text, uuid),
  erasure_done(uuid),
  erasure_failed(uuid, text, integer),
  directory_address_refusal(text, uuid, uuid),
  directory_address_taken(text, uuid, uuid),
  directory_address_answer(text, uuid, uuid),
  family_add(text, jsonb),
  parent_add(text, uuid, integer, jsonb),
  parent_edit(text, uuid, integer, jsonb),
  invitation_send(text, uuid, text, text),
  directory_save(text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function
  family_add(text, jsonb),
  parent_add(text, uuid, integer, jsonb),
  parent_edit(text, uuid, integer, jsonb),
  invitation_send(text, uuid, text, text),
  directory_save(text, jsonb),
  parent_remove(text, uuid, integer),
  erasure_list(),
  erasure_retry_start(text, uuid)
  to authenticated;
grant execute on function
  erasure_done(uuid),
  erasure_failed(uuid, text, integer)
  to service_role;

commit;
