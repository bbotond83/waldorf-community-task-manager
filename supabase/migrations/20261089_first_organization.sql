-- The one organization of a new hosted database (free hosting, FR8.2, FR9.2). Nothing else creates the row: the
-- local seed inserts it directly, so the hosted first-admin command needs this. Called only by that operator command,
-- as the schema owner. Under an advisory lock it returns the active organization that already has this name, or
-- creates it when the schema holds no organization at all. A different name while one exists is refused, so a
-- mistyped second run can never create a second organization.

create or replace function operator_first_organization(p_name text)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare v_name text; v_id uuid;
begin
  if not platform_caller_is_system() or coalesce(current_setting('role', true), 'none') = 'service_role' then
    return platform_result('denied', null, 'operator_required');
  end if;
  v_name := btrim(coalesce(p_name, ''));
  if char_length(v_name) not between 1 and 200 then
    return platform_result('validation', null, 'request_invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|first_organization', 0));
  select id into v_id from organizations
   where lower(name) = lower(v_name) and status = 'active' order by created_at, id limit 1;
  if v_id is not null then
    return platform_result('success', v_id, null);
  end if;
  if exists (select 1 from organizations) then
    return platform_result('conflict', null, 'organization_exists');
  end if;
  insert into organizations (name) values (v_name) returning id into v_id;
  return platform_result('success', v_id, null);
end $$;

revoke all on function operator_first_organization(text) from public, anon, authenticated, service_role;
