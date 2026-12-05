begin;

-- ---------------------------------------------------------------------------------------------------
-- U2 of the data safety work, part FR4: a restored family's member signs in again only through a new invitation at
-- their address, and gets their own account back. Forward-only: nothing already applied is edited; each changed
-- function is replaced here, starting from its latest body (invitation_reserve from 20261021, invitation_accept from
-- 20261049).
--   1. Reserving an invitation for a parent whose kept link (removed_member_accounts, 20261082) holds an account at the
--      invited address answers that account as the reuse target (reuse_user_id). The "an account already exists"
--      refusal does not apply to this one account (BR4.4).
--   2. Accepting with the kept account reactivates it, links the parent again, raises the access version and deletes
--      the kept link. Accepting at a different address creates the account as today, erases the old one with
--      account_replaced and deletes the link; the answer carries the erasure list (BR4.2, BR4.5).
--   3. The server sets the new password and lifts the ban only after the acceptance commits. If that fails, the
--      account stays banned and the person tries again: while the reused account's sign-in user is still banned, the
--      same invitation answers it again (reuse_repeat, already_accepted) so the server can repeat the two steps (R6).
--   4. family_restore keeps every kept link and leaves the accounts deactivated (no change; a comment says so).
-- ---------------------------------------------------------------------------------------------------

-- Whether an accepted invitation was a reuse acceptance whose service steps are not finished: the account existed
-- before the invitation (so it was not created by it), it is active and still linked to the invited parent, and its
-- sign-in user is still banned (the server lifts the ban as the last step). Once the ban is lifted the invitation is
-- spent like any other, so it never works as a second password reset.
create or replace function invitation_reuse_repeatable(p_invitation_id uuid) returns boolean
language sql stable security definer set search_path from current
as $$
  select exists (
    select 1
      from invitations i
      join accounts a on a.id = i.accepted_account_id
      join parents p on p.id = i.target_id and p.account_id = a.id
      join auth.users u on u.id = a.id
     where i.id = p_invitation_id
       and i.status = 'accepted'
       and i.role = 'parent'
       and a.created_at < i.created_at
       and a.status = 'active'
       and u.banned_until > now());
$$;

-- ---------------------------------------------------------------------------------------------------
-- 1. Reserve.
-- ---------------------------------------------------------------------------------------------------
create or replace function invitation_reserve(p_idempotency_key text, p_token_hash text) returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'invitation.accept';
  v_inv invitations%rowtype;
  v_fingerprint text;
  v_check jsonb;
  v_orphan uuid;
  v_kept uuid;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200
     or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    return platform_result('validation', null, 'request_invalid');
  end if;
  -- A reuse acceptance whose service steps failed: answer the reused account again, with this key or a new one, so the
  -- server can set the password and lift the ban (data safety U2, R6). Nothing is stored.
  select * into v_inv from invitations where token_hash = p_token_hash;
  if found and invitation_reuse_repeatable(v_inv.id) then
    return platform_result('success', v_inv.id, 'reuse_repeat')
      || jsonb_build_object('email', v_inv.email, 'reuse_user_id', v_inv.accepted_account_id,
           'orphan_user_id', null, 'reserved_at', null);
  end if;
  v_fingerprint := encode(sha256(convert_to(p_token_hash, 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  perform invitation_release_stale();
  select * into v_inv from invitations where token_hash = p_token_hash for update;
  if not found or v_inv.status in ('accepted', 'revoked', 'replaced') then
    return platform_result('validation', null, 'invitation_not_valid');
  end if;
  if v_inv.expires_at <= now() then
    return platform_result('validation', null, 'invitation_expired');
  end if;
  -- The invited parent's kept account at the invited address is given back (BR4.4).
  if v_inv.role = 'parent' and v_inv.target_id is not null then
    select k.account_id into v_kept
      from removed_member_accounts k join accounts a on a.id = k.account_id
     where k.parent_id = v_inv.target_id and a.email = v_inv.email;
  end if;
  if exists (select 1 from accounts a where a.email = v_inv.email and a.id is distinct from v_kept) then
    return platform_result('validation', null, 'account_exists');
  end if;
  if v_inv.status = 'accepting' then
    return platform_result('conflict', null, 'invitation_reserved');
  end if;
  update invitations set status = 'accepting', reserved_at = now() where id = v_inv.id;
  -- A sign-in user left by an earlier failed attempt (tagged with an invitation id, no Account) is reused.
  if v_kept is null then
    select u.id into v_orphan from auth.users u
     where lower(u.email) = v_inv.email and u.raw_app_meta_data ? 'invitation_id'
       and not exists (select 1 from accounts a where a.id = u.id)
     order by u.created_at desc limit 1;
  end if;
  return platform_result('success', v_inv.id, 'reserved')
    || jsonb_build_object('email', v_inv.email, 'orphan_user_id', v_orphan, 'reuse_user_id', v_kept,
         'reserved_at', (select i.reserved_at from invitations i where i.id = v_inv.id));
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 2. Accept.
-- ---------------------------------------------------------------------------------------------------
create or replace function invitation_accept(p_idempotency_key text, p_invitation_id uuid, p_account_id uuid)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  c_operation constant text := 'invitation.accept';
  v_inv invitations%rowtype;
  v_fingerprint text;
  v_link jsonb;
  v_family uuid;
  v_kept uuid;
  v_reuse boolean := false;
  v_replaced uuid;
  v_result jsonb;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200
     or p_invitation_id is null or p_account_id is null then
    return platform_result('validation', null, 'request_invalid');
  end if;
  select * into v_inv from invitations where id = p_invitation_id;
  if found and v_inv.target_id is not null then
    select p.family_id into v_family from parents p where p.id = v_inv.target_id;
    perform 1 from families f where f.id = v_family for update;
    perform 1 from parents p where p.id = v_inv.target_id for update;
  end if;
  select * into v_inv from invitations where id = p_invitation_id for update;
  if not found then
    return platform_result('validation', null, 'invitation_not_valid');
  end if;
  -- The repeat of a reuse acceptance whose service steps failed (R6): already done, nothing changes.
  if v_inv.accepted_account_id = p_account_id and invitation_reuse_repeatable(v_inv.id) then
    return platform_result('success', p_account_id, 'already_accepted');
  end if;
  v_fingerprint := encode(sha256(convert_to(v_inv.token_hash, 'UTF8')), 'hex');
  if v_inv.status <> 'accepting' or v_inv.reserved_at is null or v_inv.reserved_at <= now() - interval '2 minutes' then
    return platform_result('validation', null, 'invitation_not_reserved');
  end if;
  if not exists (select 1 from auth.users u where u.id = p_account_id and lower(u.email) = v_inv.email) then
    return platform_result('validation', null, 'sign_in_user_missing');
  end if;
  -- The invited parent's kept link, locked after the family and the parent (the run and a removal take the same order).
  if v_inv.role = 'parent' and v_inv.target_id is not null then
    select k.account_id into v_kept from removed_member_accounts k where k.parent_id = v_inv.target_id for update;
  end if;
  v_reuse := v_kept is not null and v_kept = p_account_id
    and exists (select 1 from accounts a where a.id = p_account_id and a.email = v_inv.email);
  if v_reuse then
    if exists (select 1 from accounts a where a.email = v_inv.email and a.id <> p_account_id) then
      return platform_result('conflict', null, 'account_exists');
    end if;
  elsif exists (select 1 from accounts a where a.id = p_account_id or a.email = v_inv.email) then
    return platform_result('conflict', null, 'account_exists');
  end if;

  v_link := invitation_accept_parent(v_inv.id, p_account_id);
  if v_link->>'state' <> 'success' then
    update invitations set status = 'pending', reserved_at = null where id = v_inv.id and status = 'accepting';
    return v_link;
  end if;

  if v_reuse then
    -- The same account comes back (BR4.4): active again, linked, its kept link gone.
    update accounts set status = 'active' where id = p_account_id;
    delete from removed_member_accounts where parent_id = v_inv.target_id;
  else
    insert into accounts (id, email, organization_id) values (p_account_id, v_inv.email, v_inv.organization_id);
    if v_kept is not null then
      -- A different address: the old account is erased, never left behind (BR4.5, BR5.1).
      perform identity_erase_account(v_kept, 'account_replaced');
      delete from removed_member_accounts where parent_id = v_inv.target_id;
      v_replaced := v_kept;
    end if;
  end if;
  insert into app_role_grants (subject_id, role, scope_type, scope_id, organization_id, granted_by_account_id)
  select p_account_id, v_inv.role, v_inv.scope_type, v_inv.scope_id, v_inv.organization_id, v_inv.created_by_account_id
   where not exists (
     select 1 from app_role_grants g
      where g.subject_id = p_account_id and g.role = v_inv.role and g.scope_type = v_inv.scope_type
        and g.scope_id is not distinct from v_inv.scope_id and g.revoked_at is null);
  insert into app_authorization_versions (subject_id, authorization_version) values (p_account_id, 1)
  on conflict (subject_id) do update set authorization_version = app_authorization_versions.authorization_version + 1;
  update invitations
     set status = 'accepted', accepted_at = now(), accepted_account_id = p_account_id, reserved_at = null
   where id = v_inv.id;
  v_result := platform_finish_operation(c_operation, p_idempotency_key, v_fingerprint, 'role.grant', 'invitation',
    v_inv.id, v_inv.organization_id, identity_scope_group(v_inv.organization_id, v_inv.scope_type, v_inv.scope_id),
    'success', p_account_id, null, 'invitation:' || v_inv.id::text);
  if v_replaced is not null and v_result->>'state' = 'success' then
    v_result := v_result || jsonb_build_object('erasures', identity_erasure_list(array[v_replaced]));
  end if;
  return v_result;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 3. Restore: unchanged.
-- ---------------------------------------------------------------------------------------------------
comment on function family_restore(text, uuid, integer) is
  'Data safety U2 (BR4.1, BR4.2): keeps every kept link in removed_member_accounts and leaves the accounts '
  'deactivated; a restored member signs in again only by accepting a new invitation at their address.';

-- ---------------------------------------------------------------------------------------------------
-- Rights: the two replaced functions stay admin access only; the helper is internal.
-- ---------------------------------------------------------------------------------------------------
revoke all on function
  invitation_reuse_repeatable(uuid),
  invitation_reserve(text, text),
  invitation_accept(text, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  invitation_reserve(text, text),
  invitation_accept(text, uuid, uuid)
  to service_role;

commit;
