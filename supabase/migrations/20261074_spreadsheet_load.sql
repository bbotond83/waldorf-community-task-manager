begin;

-- ---------------------------------------------------------------------------------------------------
-- U15 Spreadsheet migration. Forward-only: nothing already applied is edited; changed functions are replaced here, each
-- starting from its latest body (migration_load_family from 20261049, migration_load_todo from 20261072,
-- migration_load_book and library_owner_has_rights from 20261058).
--   The five migration_* functions are callable by the service role only (BR180.16, NFR3.1). No new table.
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- 1. The audit action list gains the run record of the one-off load (BR180.15); every earlier action stays valid.
-- ---------------------------------------------------------------------------------------------------
alter table audit_events drop constraint audit_events_action_check;
alter table audit_events add constraint audit_events_action_check check (action in (
  'role.grant', 'role.revoke', 'role.first_super_admin',
  'approval.approve', 'approval.reject',
  'import.commit',
  'lifecycle.anonymize', 'lifecycle.delete', 'lifecycle.hold_place', 'lifecycle.hold_release',
  'lifecycle.parent_removed', 'lifecycle.family_removed',
  'account.deactivate', 'account.reactivate',
  'rota.publish', 'rota.discard',
  'profile.sharing_changed', 'account.password_changed', 'account.email_change_requested',
  'account.email_changed', 'family.added', 'parent.added', 'parent.removed', 'invitation.sent',
  'family.standing_set', 'weekend_pick.assign',
  'event.cancelled', 'event.organiser_marked', 'event.organiser_unmarked', 'event.signup_removed',
  'event.offer_removed', 'event.name_cleared', 'event.removal_applied',
  'library_book_returned_by_admin', 'library_book_changed_by_admin', 'library_book_removed_by_admin',
  'library_owner_changed_by_admin', 'library_removal_applied',
  'swap.reversed', 'duty.reassigned', 'swap.denied', 'cancellation.denied',
  'recurring_schedule_saved', 'recurring_schedule_set_active', 'recurring_occurrence_done',
  'recurring_occurrence_undone', 'recurring_occurrence_skipped', 'recurring_removal_applied',
  'checklist.template_removed', 'checklist.template_restored', 'checklist.claim_removed',
  'checklist.done_undone', 'checklist.removal_applied',
  'animal_calendar.saved', 'animal_slots.created',
  'todo.claim_freed', 'todo.done_undone', 'todo.pulled_to_event', 'todo.removal_applied', 'todo.migration_loaded',
  'migration.run'
));

-- ---------------------------------------------------------------------------------------------------
-- 2. The family load (BR180.7, BR180.16). It now also takes the three optional profile details, each optional and
--    checked here, so the parent check shared with the signed-in commands stays as it is. It never writes the sharing
--    choice. A changed payload of a loaded key answers with the stored family only for the community that stored it.
-- ---------------------------------------------------------------------------------------------------
create or replace function migration_load_family(p_source_key text, p_organization_id uuid, p_family jsonb)
returns jsonb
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
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_source_key is null or char_length(p_source_key) not between 1 and 200
     or p_organization_id is null or p_family is null or jsonb_typeof(p_family) <> 'object'
     or not exists (select 1 from organizations o where o.id = p_organization_id) then
    return platform_result('validation', null, 'request_invalid');
  end if;
  v_hash := encode(sha256(convert_to(p_family::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|load|' || p_source_key, 0));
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
-- 3. The to-do load (BR180.10, NFR3.3). A family owner must be active, and its row is share-locked before any task row,
--    as in todo_task_save, so a removal either finishes first (the load refuses) or waits for the new task and then
--    handles it. A repeated key still answers before any of this.
-- ---------------------------------------------------------------------------------------------------
create or replace function migration_load_todo(p_source_key text, p_organization_id uuid, p_todo jsonb)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_detail text;
  v_existing uuid;
  v_topic text;
  v_priority integer;
  v_description text;
  v_materials text;
  v_note text;
  v_status text;
  v_not_before date;
  v_deadline date;
  v_done_date date;
  v_group_name text;
  v_group uuid;
  v_family uuid;
  v_count integer;
  v_id uuid;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_source_key is null or char_length(p_source_key) not between 1 and 200
     or p_organization_id is null or p_todo is null or jsonb_typeof(p_todo) <> 'object'
     or not exists (select 1 from organizations o where o.id = p_organization_id) then
    return platform_result('validation', null, 'request_invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|load-todo|' || p_source_key, 0));
  select t.id into v_existing from todo_tasks t where t.organization_id = p_organization_id and t.source_key = p_source_key;
  if found then
    return platform_result('success', v_existing, 'replayed');
  end if;

  begin
    v_topic := checklist_text(p_todo->'topic', 'topic', 200, true);
    v_description := checklist_text(p_todo->'description', 'description', 2000);
    v_materials := checklist_text(p_todo->'materials', 'materials', 500);
    v_note := checklist_text(p_todo->'note', 'note', 1000);
    v_priority := checklist_int(p_todo->'priority', 'priority', 1, 3, null);
    v_status := coalesce(nullif(btrim(coalesce(p_todo->>'status', '')), ''), 'open');
    if v_status not in ('open', 'in_progress', 'done', 'postponed') then
      perform platform_field_invalid('status');
    end if;
    -- The load sets no claimant, and in progress needs one: a sheet row in progress is stored as open.
    if v_status = 'in_progress' then
      v_status := 'open';
    end if;
    if v_status = 'postponed' and v_note is null then
      perform platform_field_invalid('note', 'required');
    end if;
    begin
      v_not_before := nullif(p_todo->>'not_before', '')::date;
    exception when others then
      perform platform_field_invalid('not_before');
    end;
    begin
      v_deadline := nullif(p_todo->>'deadline', '')::date;
    exception when others then
      perform platform_field_invalid('deadline');
    end;
    begin
      v_done_date := nullif(p_todo->>'done_date', '')::date;
    exception when others then
      perform platform_field_invalid('done_date');
    end;
    if v_not_before is not null and v_deadline is not null and v_not_before > v_deadline then
      perform platform_field_invalid('not_before', 'not_before_after_deadline');
    end if;

    v_group_name := nullif(btrim(coalesce(p_todo->>'owner_group_name', '')), '');
    if v_group_name is not null then
      if nullif(p_todo->>'owner_family_id', '') is not null then
        perform platform_field_invalid('owner', 'one_only');
      end if;
      select count(*), min(g.id::text)::uuid into v_count, v_group
        from groups g where g.organization_id = p_organization_id and lower(g.name) = lower(v_group_name) and g.status <> 'archived';
      if v_count <> 1 then
        perform platform_field_invalid('owner', 'not_found');
      end if;
    elsif nullif(p_todo->>'owner_family_id', '') is not null then
      v_family := platform_try_uuid(p_todo->>'owner_family_id');
      if v_family is null then
        perform platform_field_invalid('owner', 'not_found');
      end if;
      -- The family row first, before any task row: the removal takes it for update, then the task rows.
      perform 1 from families f
        where f.id = v_family and f.organization_id = p_organization_id and f.status = 'active' for share;
      if not found then
        perform platform_field_invalid('owner', 'not_found');
      end if;
    else
      perform platform_field_invalid('owner', 'one_required');
    end if;

    insert into todo_tasks (organization_id, owner_group_id, owner_family_id, topic, priority, description, materials, status,
                            note, not_before, deadline, done_at, source_key)
    values (p_organization_id, v_group, v_family, v_topic, v_priority, v_description, v_materials, v_status, v_note,
            v_not_before, v_deadline,
            case when v_status = 'done' then coalesce(v_done_date::timestamp at time zone 'Europe/Budapest', now()) end,
            p_source_key)
    returning id into v_id;
    perform todo_history_add(v_id, 'migrated', null, v_status, 'system', null);
    perform platform_audit_write('todo.migration_loaded', 'todo_task', v_id, p_organization_id, v_group, 'success', 'loaded');
    return platform_result('success', v_id, null);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 4. The parent lookup for book owners (BR180.16). Names are compared in the comparison form of BR180.18: NFC, every run
--    of white space (line breaks and non-breaking spaces included, the same characters the script treats as space) as
--    one space, trimmed, lower case. Accents are kept. It answers with one identifier or none, and nothing else.
-- ---------------------------------------------------------------------------------------------------
create or replace function migration_comparison_name(p_text text) returns text
language sql immutable set search_path from current
as $$
  select lower(btrim(regexp_replace(
    normalize(coalesce(p_text, ''), NFC),
    '[\t\n\v\f\r    -     　﻿]+', ' ', 'g'), ' '))
$$;

create or replace function migration_find_parent(p_organization_id uuid, p_full_name text)
returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_name text;
  v_ids uuid[];
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  v_name := migration_comparison_name(p_full_name);
  if p_organization_id is null or char_length(v_name) not between 1 and 200
     or not exists (select 1 from organizations o where o.id = p_organization_id) then
    return platform_result('validation', null, 'request_invalid');
  end if;
  select array_agg(p.id) into v_ids
    from parents p
    join families f on f.id = p.family_id and f.organization_id = p.organization_id
   where p.organization_id = p_organization_id and p.status = 'active' and f.status = 'active'
     and migration_comparison_name(p.display_name) = v_name;
  if cardinality(v_ids) = 1 then
    return platform_result('success', v_ids[1], null);
  end if;
  return platform_result('success', null, 'parent_not_single');
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 5. The run record (BR180.15, NFR4.1): one audit entry per run, aimed at the community, holding counts only in one
--    exact text form, so no name or cell value can be written through it.
-- ---------------------------------------------------------------------------------------------------
create or replace function migration_record_run(p_organization_id uuid, p_counts text)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_id uuid;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_organization_id is null or p_counts is null or char_length(p_counts) > 500
     or p_counts !~ '^families:[0-9]+[.][0-9]+[.][0-9]+[.][0-9]+_todo:[0-9]+[.][0-9]+[.][0-9]+_books:[0-9]+[.][0-9]+[.][0-9]+$'
     or not exists (select 1 from organizations o where o.id = p_organization_id) then
    return platform_result('validation', null, 'request_invalid');
  end if;
  v_id := platform_audit_write('migration.run', 'community', p_organization_id, p_organization_id, null, 'success',
                               p_counts);
  return platform_result('success', v_id, null);
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 6. The book load (BR180.19, NFR3.3). A parent owner needs no account yet. The owner's family row is share-locked and
--    the parent and family are checked again under that lock, so a removal running at the same time either finishes
--    first (the load refuses) or waits and then clears the new book's owner. The owner check of the signed-in commands
--    (library_owner_problem) is not changed and still requires an account.
-- ---------------------------------------------------------------------------------------------------
create or replace function migration_load_book(p_source_key text, p_organization_id uuid, p_book jsonb)
returns jsonb
language plpgsql security definer set search_path from current
as $$
declare
  v_detail text;
  v_existing uuid;
  v_title text;
  v_authors text;
  v_description text;
  v_owner uuid;
  v_owner_name text;
  v_family uuid;
  v_active boolean;
  v_id uuid;
begin
  if not platform_caller_is_system() then
    return platform_result('denied', null, 'admin_access_required');
  end if;
  if p_source_key is null or char_length(p_source_key) not between 1 and 200
     or p_organization_id is null or p_book is null or jsonb_typeof(p_book) <> 'object'
     or not exists (select 1 from organizations o where o.id = p_organization_id) then
    return platform_result('validation', null, 'request_invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|load-book|' || p_source_key, 0));
  select b.id into v_existing from books b where b.source_key = p_source_key;
  if found then
    return platform_result('success', v_existing, 'replayed');
  end if;

  begin
    v_title := btrim(coalesce(p_book->>'title', ''));
    v_authors := btrim(coalesce(p_book->>'authors', ''));
    v_description := nullif(btrim(coalesce(p_book->>'description', '')), '');
    v_owner_name := nullif(btrim(coalesce(p_book->>'owner_name', '')), '');
    if char_length(v_title) not between 1 and 200 then
      perform platform_field_invalid('title');
    end if;
    if char_length(v_authors) not between 1 and 200 then
      perform platform_field_invalid('authors');
    end if;
    if char_length(v_description) > 1000 then
      perform platform_field_invalid('description');
    end if;
    if nullif(p_book->>'owner_parent_id', '') is not null then
      v_owner := platform_try_uuid(p_book->>'owner_parent_id');
      if v_owner is null then
        perform platform_field_invalid('owner_parent_id');
      end if;
      if v_owner_name is not null then
        perform platform_field_invalid('owner', 'one_only');
      end if;
      select p.family_id into v_family from parents p
       where p.id = v_owner and p.organization_id = p_organization_id;
      if not found then
        perform platform_field_invalid('owner_parent_id', 'unknown');
      end if;
      perform 1 from families f where f.id = v_family for share;
      -- A new statement, so it sees what a removal committed while this load waited for the lock.
      select p.status = 'active' and f.status = 'active' into v_active
        from parents p join families f on f.id = p.family_id
       where p.id = v_owner and p.organization_id = p_organization_id;
      if v_active is distinct from true then
        perform platform_field_invalid('owner_parent_id', 'not_a_parent');
      end if;
    elsif v_owner_name is null then
      perform platform_field_invalid('owner', 'one_required');
    elsif char_length(v_owner_name) > 200 then
      perform platform_field_invalid('owner_name');
    end if;
    insert into books (organization_id, title, authors, description, owner_parent_id, owner_name, source_key)
    values (p_organization_id, v_title, v_authors, v_description, v_owner, v_owner_name, p_source_key)
    returning id into v_id;
    return platform_result('success', v_id, null);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 7. An owner with rights (BR134.1 as changed by BR180.19): an active parent of an active family who also has an
--    account. Until the account is linked, a super admin records the book's return.
-- ---------------------------------------------------------------------------------------------------
create or replace function library_owner_has_rights(p_owner_parent_id uuid) returns boolean
language sql stable security definer set search_path from current
as $$
  select coalesce((select true from parents p join families f on f.id = p.family_id
                    where p.id = p_owner_parent_id and p.status = 'active' and f.status = 'active'
                      and p.account_id is not null), false)
$$;

-- ---------------------------------------------------------------------------------------------------
-- 8. Function rights (C1, NFR3.1). Every new or changed function starts with no rights; only the five load functions
--    are then granted, to the service role only. The two helpers stay with nobody.
-- ---------------------------------------------------------------------------------------------------
revoke all on function
  migration_load_family(text, uuid, jsonb),
  migration_load_todo(text, uuid, jsonb),
  migration_comparison_name(text),
  migration_find_parent(uuid, text),
  migration_record_run(uuid, text),
  migration_load_book(text, uuid, jsonb),
  library_owner_has_rights(uuid)
  from public, anon, authenticated, service_role;

grant execute on function
  migration_load_family(text, uuid, jsonb),
  migration_load_todo(text, uuid, jsonb),
  migration_find_parent(uuid, text),
  migration_record_run(uuid, text),
  migration_load_book(text, uuid, jsonb)
  to service_role;

commit;
