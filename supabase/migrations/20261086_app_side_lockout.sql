-- App-side sign-in lockout (security patch). The password-verification hook needs a paid hosted plan, so the
-- lockout moves fully into the app (BR2.3): one database step decides "locked or allowed" and reserves the
-- attempt under a per-address lock, so simultaneous wrong passwords cannot all pass the check.
-- Rule unchanged: five attempts within 15 minutes lock the address until 15 minutes after the latest attempt that
-- completes such a window (identity_sign_in_locked is not touched). Attempts made while locked are not stored.

-- The steps this replaces: the separate check and record, the two-argument clear and the hook itself.
drop function if exists sign_in_lockout_check(text);
drop function if exists sign_in_attempt_record(text);
drop function if exists sign_in_attempt_clear(text, uuid);
drop function if exists password_verification_hook(jsonb);

-- Decides and reserves in one transaction. 'locked' stores nothing; 'reserved' stores one attempt row and returns
-- its id, so the app can release exactly that row when the sign-in service itself fails (outage, rate limit).
-- A reservation that is never released counts as a failure and expires with the normal 15-minute rule.
-- A request that cannot get the per-address lock within 5 seconds fails (the app then answers "try again").
create function sign_in_attempt_reserve(p_email_hash text) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout to '5s'
as $$
declare v_id uuid;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_email_hash is null or p_email_hash !~ '^[a-f0-9]{64}$' then
    return platform_result('validation', null, 'email_hash_invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|sign_in|' || p_email_hash, 0));
  if identity_sign_in_locked(p_email_hash) then
    return platform_result('success', null, 'locked');
  end if;
  insert into sign_in_attempts (email_hash) values (p_email_hash) returning id into v_id;
  delete from sign_in_attempts
   where id in (select id from sign_in_attempts where email_hash = p_email_hash
                 order by attempted_at desc, id offset 20);
  return platform_result('success', null, 'reserved') || jsonb_build_object('attempt_id', v_id);
end $$;

-- Removes only the reservation that one request made, so an outage never counts against a person and never
-- touches another request's reservation or a recorded failure.
create function sign_in_attempt_release(p_email_hash text, p_attempt_id uuid) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout to '5s'
as $$
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_email_hash is null or p_email_hash !~ '^[a-f0-9]{64}$' then
    return platform_result('validation', null, 'email_hash_invalid');
  end if;
  if p_attempt_id is null then
    return platform_result('validation', null, 'attempt_missing');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|sign_in|' || p_email_hash, 0));
  delete from sign_in_attempts where id = p_attempt_id and email_hash = p_email_hash;
  return platform_result('success', null, 'released');
end $$;

-- Clears every attempt of an address (a successful sign-in, a correct current password, a finished password
-- reset). It takes the same per-address lock, so it never interleaves with a reserve for that address.
create function sign_in_attempt_clear(p_email_hash text) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout to '5s'
as $$
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_email_hash is null or p_email_hash !~ '^[a-f0-9]{64}$' then
    return platform_result('validation', null, 'email_hash_invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|sign_in|' || p_email_hash, 0));
  delete from sign_in_attempts where email_hash = p_email_hash;
  return platform_result('success', null, 'cleared');
end $$;

revoke all on function
  sign_in_attempt_reserve(text), sign_in_attempt_release(text, uuid), sign_in_attempt_clear(text)
  from public, anon, authenticated, service_role;
grant execute on function
  sign_in_attempt_reserve(text), sign_in_attempt_release(text, uuid), sign_in_attempt_clear(text)
  to service_role;
