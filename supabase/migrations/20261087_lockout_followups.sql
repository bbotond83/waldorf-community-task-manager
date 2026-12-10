-- Follow-ups to the app-side lockout (20261086; code review R-01 and R-04). Applied migration files are never
-- edited, so both changes are a new file.

-- R-01: the password hook is gone; the schema access granted to the sign-in service's database role only for that
-- hook goes with it. No app function was ever executable by that role.
do $$
begin
  execute format('revoke usage on schema %I from supabase_auth_admin', current_schema());
end $$;

-- R-04: a request that waited for the per-address lock used to stamp its attempt with the transaction start time,
-- a few seconds early. The attempt is now stamped when it is written (clock_timestamp), so the window starts when
-- the attempt really happened. Everything else is unchanged; the grants stay as they were.
create or replace function sign_in_attempt_reserve(p_email_hash text) returns jsonb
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
  insert into sign_in_attempts (email_hash, attempted_at) values (p_email_hash, clock_timestamp())
    returning id into v_id;
  delete from sign_in_attempts
   where id in (select id from sign_in_attempts where email_hash = p_email_hash
                 order by attempted_at desc, id offset 20);
  return platform_result('success', null, 'reserved') || jsonb_build_object('attempt_id', v_id);
end $$;
