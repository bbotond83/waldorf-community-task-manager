begin;

-- ---------------------------------------------------------------------------------------------------
-- U1 Removal races and lock order (FR1.1 to FR1.7, FR2.1 to FR2.4). Forward-only: nothing already applied is edited;
-- changed functions are replaced here, each starting from its latest body.
--   1. A command that names another family or parent (a book owner, an event role, a to-do claimant, the target of a
--      reassignment, the subject of a role) takes that family's standing lock shared, together with its caller's own, in
--      one pass in ascending key order, before any row lock (BR1.1). It reads the named person's status again after the
--      locks are held, so no removal can overlap it (BR1.2). A removal's clean-up then sees every record such a command
--      wrote, and a command that came second is refused with its usual answer (BR2).
--   2. A removal step that chooses rows by reading and then locks them repeats choose, lock, choose until the locked set
--      is the current set, at most five times, then refuses with VERSION_CONFLICT and changes nothing (BR3.1, BR4.5).
--   3. One lock order for explicit locks (BR4.1): standing locks in ascending key order, family rows, duty rows
--      ascending, place rows ascending, then every other row. A removal takes every duty and then every place it will
--      touch in one pass before its steps (BR4.2), and its family and parent rows in the no-key-update mode (BR4.3).
--      The swap answer keeps its recorded exemption from the standing lock and is not changed (BR4.4).
--   4. Every function changed here carries lock_timeout = 5s (NFR6.10): one wait never lasts longer, and a wait that
--      passes the limit ends the whole call with "lock not available" (55P03), which the application treats like a
--      deadlock or a serialisation failure and answers with "try again".
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- 1. The shared entry with named families (D5, BR1.1, BR1.5). The three-input form of 20261073 is untouched and behaves
--    exactly as before: it is the case of an empty list, so every command that names nobody else is unchanged, and the
--    swap answer keeps its exemption. The new form has a fourth input without a default, so a call with three inputs
--    can never resolve to it.
--    The list is de-duplicated; more than 50 families are refused with status too_many_named before any lock is taken
--    (not even the caller's own), never truncated, because a family dropped from the list would be left unlocked. Ids
--    that match no family of the caller's own community are dropped silently: they take no lock and cost no wait, so
--    another community's family behaves exactly like an unknown id (NFR5.2, NFR5.8). The standing locks of the caller's
--    own family and of every named family are taken shared in one ascending key pass (BR4.1); several shared locks never
--    wait for each other, only a removal (exclusive) waits or is waited for. The idempotency key lock follows.
-- ---------------------------------------------------------------------------------------------------
create or replace function platform_idempotency_check(
  p_operation text, p_key text, p_fingerprint text, p_named_families uuid[]
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_account uuid;
  v_family uuid;
  v_named uuid[];
  v_lock bigint;
  v_row idempotency_records%rowtype;
begin
  select coalesce(array_agg(distinct n.id), '{}'::uuid[]) into v_named
    from unnest(coalesce(p_named_families, '{}'::uuid[])) as n(id)
   where n.id is not null;
  if cardinality(v_named) > 50 then
    return jsonb_build_object('status', 'too_many_named');
  end if;
  v_account := platform_actor_account();
  -- The system caller takes no lock, as in the three-input form.
  if not platform_caller_is_system() then
    select p.family_id into v_family from parents p where p.account_id = v_account;
    select coalesce(array_agg(f.id), '{}'::uuid[]) into v_named
      from families f where f.id = any (v_named) and f.organization_id = identity_actor_organization();
    -- BR4.1: all standing locks in one pass, ascending by key. The union drops a family that is both the caller's own
    -- and named.
    for v_lock in
      select k.lock_key
        from (select platform_family_standing_key(v_family) as lock_key where v_family is not null
              union
              select platform_family_standing_key(n) from unnest(v_named) as n) k
       order by k.lock_key
    loop
      perform pg_advisory_xact_lock_shared(v_lock);
    end loop;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(current_schema() || '|' || v_account::text || '|' || p_operation || '|' || p_key, 0));
  select * into v_row from idempotency_records
   where account_id = v_account and operation = p_operation and idempotency_key = p_key;
  if not found or v_row.expires_at <= now() then
    return jsonb_build_object('status', 'new');
  end if;
  if v_row.request_fingerprint = p_fingerprint then
    return jsonb_build_object('status', 'replay', 'state', v_row.result_state, 'reference', v_row.result_reference);
  end if;
  return jsonb_build_object('status', 'conflict');
end $$;

-- The family of a named parent, read only within the caller's own community (BR1.5): a parent of another community, or
-- one that does not exist, gives null, so no lock is taken for it. A parent's family never changes (no function updates
-- parents.family_id; a test guards this), so the family read before the locks is the family locked.
create or replace function platform_named_family_of_parent(p_parent_id uuid) returns uuid
language sql stable security definer set search_path from current
as $$
  select p.family_id from parents p
   where p.id = p_parent_id and p.organization_id = identity_actor_organization()
$$;

-- ---------------------------------------------------------------------------------------------------
-- 2. The lock pass of a removal (D3, BR4.2). The duties and places a removal of a family (or of a parent alone) will
--    touch: the family's own duties and places; for a family also the duties and places of every open swap or
--    cancellation request that involves it, and the places a weekend pick can reach from them (the same set the duty
--    change commands lock together with their own places, BR77.1). Duties are locked ascending, then places ascending,
--    exactly as the swap, cancellation and swap-answer commands do, so whichever starts first wins and the other waits:
--    neither can hold a row the other needs. The set is chosen, locked, chosen again, until the two agree (BR3.1), at
--    most five times, then the whole removal is refused with VERSION_CONFLICT and nothing is changed.
-- ---------------------------------------------------------------------------------------------------
create or replace function lifecycle_removal_lock_set(
  p_family_id uuid, p_with_requests boolean, out o_tasks uuid[], out o_places uuid[]
)
language plpgsql stable security definer set search_path from current
as $$
declare
  v_base uuid[];
begin
  select coalesce(array_agg(distinct x.id order by x.id), '{}'::uuid[]) into v_base
    from (select a.id from assignments a where a.family_id = p_family_id and a.status <> 'removed'
          union
          select unnest(array[r.assignment_id, r.target_assignment_id])
            from change_requests r
           where p_with_requests and r.status = 'open'
             and (r.source_family_id = p_family_id or r.target_family_id = p_family_id)) x
   where x.id is not null;
  select coalesce(array_agg(distinct y.id order by y.id), '{}'::uuid[]) into o_places
    from (select unnest(v_base) as id
          union
          select unnest(dutychanges_pick_places(v_base)) where p_with_requests) y;
  select coalesce(array_agg(distinct z.id order by z.id), '{}'::uuid[]) into o_tasks
    from (select unnest(reminder_family_task_set(p_family_id)) as id
          union
          select a.task_id from assignments a where a.id = any (o_places)
          union
          select unnest(array[r.source_task_id, r.target_task_id])
            from change_requests r
           where p_with_requests and r.status = 'open'
             and (r.source_family_id = p_family_id or r.target_family_id = p_family_id)) z
   where z.id is not null;
end $$;

create or replace function lifecycle_lock_duties_and_places(p_family_id uuid, p_with_requests boolean) returns void
language plpgsql security definer set search_path from current
as $$
declare
  v_set record;
  v_locked_tasks uuid[];
  v_locked_places uuid[];
  v_tries integer := 0;
begin
  loop
    select * into v_set from lifecycle_removal_lock_set(p_family_id, p_with_requests);
    exit when v_set.o_tasks = v_locked_tasks and v_set.o_places = v_locked_places;
    v_tries := v_tries + 1;
    if v_tries > 5 then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    -- BR4.1: every duty ascending, then every place ascending.
    perform 1 from tasks t where t.id = any (v_set.o_tasks) order by t.id for update;
    perform 1 from assignments a where a.id = any (v_set.o_places) order by a.id for update;
    v_locked_tasks := v_set.o_tasks;
    v_locked_places := v_set.o_places;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 3. The commands that name another family or parent. Each one passes the named families to the new entry, so the
--    locks are held before the first row lock and before the status is read again. Everything else is as it was.
-- ---------------------------------------------------------------------------------------------------

-- From 20261059. Named: the family the duty is given to. The status of that family is read after the entry, so a family
-- removed in the meantime is refused as ineligible (BR2.1).
create or replace function duty_reassign(
  p_idempotency_key text, p_duty_id uuid, p_expected_version integer, p_family_id uuid
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  c_operation constant text := 'duty.reassign';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_out jsonb;
  v_task tasks%rowtype;
  v_reached boolean;
  v_place_ids uuid[];
  v_place assignments%rowtype;
  v_has_place boolean := false;
  v_old uuid;
  v_req change_requests%rowtype;
  v_refusal jsonb;
  v_c11 jsonb;
  v_place_id uuid;
  v_version integer;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', p_duty_id::text, p_expected_version::text, p_family_id::text), 'UTF8')), 'hex');
  -- BR1.1: the target family's standing lock, shared, with the caller's own, before any row lock. An id of another
  -- community, or an unknown one, adds no lock (BR1.5).
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint, array[p_family_id]);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  elsif v_check->>'status' = 'too_many_named' then
    return platform_result('validation', null, 'request_invalid');
  end if;

  begin
    v_org := identity_actor_organization();
    select * into v_task from tasks t where t.id = p_duty_id and t.organization_id = v_org;
    if found then
      v_reached := case when v_task.origin_kind <> 'manual' then coalesce(has_super_scope(v_org), false)
                        else coalesce(has_core_scope(v_org, v_task.group_id), false) end;
    end if;
    if not found or not v_reached then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    if p_family_id is null then
      perform platform_field_invalid('family_id');
    end if;
    if p_expected_version is null then
      perform platform_field_invalid('expected_version');
    end if;
    if v_task.origin_kind = 'weekend_slot' then
      perform platform_abort('conflict', 'SWAP_SLOT_FOLLOWS_WEEK');
    end if;
    if not exists (select 1 from families f where f.id = p_family_id and f.organization_id = v_org) then
      perform platform_field_invalid('family_id');
    end if;

    select coalesce(array_agg(a.id order by a.id), '{}'::uuid[]) into v_place_ids
      from assignments a where a.task_id = v_task.id and a.status <> 'removed';
    perform dutychanges_lock(array[v_task.id], v_place_ids);
    select coalesce(array_agg(a.id order by a.id), '{}'::uuid[]) into v_place_ids
      from assignments a where a.task_id = v_task.id and a.status <> 'removed';
    if cardinality(v_place_ids) > 1 then
      perform platform_abort('conflict', 'DUTY_HAS_SEVERAL_PLACES');
    end if;
    select * into v_task from tasks where id = v_task.id;
    if cardinality(v_place_ids) = 1 then
      select * into v_place from assignments where id = v_place_ids[1];
      v_has_place := true;
    end if;
    if (v_has_place and v_place.version <> p_expected_version)
       or (not v_has_place and v_task.version <> p_expected_version) then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    if v_task.status <> 'open' or v_task.starts_at <= now() then
      perform platform_abort('conflict', 'DUTY_CLOSED');
    end if;
    if exists (select 1 from assignments x
                where x.task_id = v_task.id and x.family_id = p_family_id and x.status <> 'removed') then
      perform platform_abort('conflict', 'DUTY_ALREADY_ASSIGNED');
    end if;
    -- BR1.2, BR2.1: read after the standing lock of the target family is held.
    if exists (select 1 from families f where f.id = p_family_id and f.status <> 'active') then
      perform platform_abort('conflict', 'DUTY_INELIGIBLE', jsonb_build_object('reason', 'family_inactive'));
    end if;
    v_refusal := duty_standing_check_task(p_family_id, v_task.id);
    if v_refusal is not null then
      perform platform_abort('conflict', 'DUTY_INELIGIBLE', jsonb_build_object('reason', v_refusal->>'reason'));
    end if;
    if v_has_place then
      v_c11 := rota_check_change(jsonb_build_array(
        jsonb_build_object('place_id', v_place.id, 'new_family_id', p_family_id)));
      if not (v_c11->>'allowed')::boolean then
        perform platform_abort('conflict', v_c11->>'code');
      end if;

      -- An open swap or cancellation on the place ends here, and everyone concerned is told (BR74.4).
      select * into v_req from change_requests r
       where r.status = 'open' and (r.assignment_id = v_place.id or r.target_assignment_id = v_place.id)
       for update;
      if found then
        perform dutychanges_end_request(v_req.id, 'cancelled', 'duty_reassigned');
        if v_req.kind = 'swap' then
          perform dutychanges_notify(v_req.source_family_id, 'swap_cancelled', v_req.id);
          perform dutychanges_notify(v_req.target_family_id, 'swap_cancelled', v_req.id);
        else
          perform dutychanges_notify(v_req.source_family_id, 'cancellation_decided', v_req.id);
        end if;
      end if;
      select a.version into v_version from assignments a where a.id = v_place.id;
      v_old := v_place.family_id;
      perform place_reassign(v_place.id, v_version, p_family_id);
      v_place_id := v_place.id;
    else
      select (place_add(v_task.id, p_family_id)->>'reference')::uuid into v_place_id;
      v_c11 := rota_check_change(jsonb_build_array(
        jsonb_build_object('place_id', v_place_id, 'new_family_id', p_family_id)));
      if not (v_c11->>'allowed')::boolean then
        perform platform_abort('conflict', v_c11->>'code');
      end if;
    end if;
    perform rota_adjust_picks_after_change(jsonb_build_array(
      jsonb_build_object('place_id', v_place_id, 'new_family_id', p_family_id)));
    perform reminder_plan_tasks(array[v_task.id]);
    select a.version into v_version from assignments a where a.id = v_place_id;
    if v_old is not null and cardinality(rota_notice_parents(v_old)) > 0 then
      perform notice_send(rota_notice_parents(v_old), 'duty_reassigned', 'task', v_task.id,
                          'duty_reassigned:' || v_place_id::text || ':' || v_version::text);
    end if;
    if cardinality(rota_notice_parents(p_family_id)) > 0 then
      perform notice_send(rota_notice_parents(p_family_id), 'duty_reassigned', 'task', v_task.id,
                          'duty_reassigned:' || v_place_id::text || ':' || v_version::text);
    end if;
    perform platform_audit_write('duty.reassigned', 'assignment', v_place_id, v_org, v_task.group_id, 'success',
                                 'reassigned');

    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_place_id);
    return platform_result('success', v_place_id, null) || jsonb_build_object('assignment_version', v_version);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    v_out := v_detail::jsonb;
    if v_out->>'state' = 'denied' then
      perform dutychanges_record_denial(c_operation, p_idempotency_key, v_fingerprint, 'duty.reassigned', 'task',
                                        p_duty_id);
    end if;
    return v_out;
  end;
end $$;

-- From 20261058. Named: the owner's family, when another parent is named. library_owner_problem reads the owner's
-- status, and that of the owner's family, after the entry: an owner removed first is refused with the existing owner
-- refusal and no book is written (BR2.2).
create or replace function library_book_add(
  p_idempotency_key text, p_title text, p_authors text, p_description text, p_owner_parent_id uuid default null
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  c_operation constant text := 'library.book_add';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_parent uuid;
  v_title text;
  v_authors text;
  v_description text;
  v_owner uuid;
  v_problem text;
  v_id uuid;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', coalesce(p_title, ''), coalesce(p_authors, ''),
    coalesce(p_description, ''), coalesce(p_owner_parent_id::text, '')), 'UTF8')), 'hex');
  -- BR1.1: the named owner's family, shared, before any row lock.
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint,
                                        array[platform_named_family_of_parent(p_owner_parent_id)]);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  elsif v_check->>'status' = 'too_many_named' then
    return platform_result('validation', null, 'request_invalid');
  end if;

  begin
    v_parent := identity_linked_parent();
    -- A parent, a group admin or a super admin adds; a teacher has none of these (BR131.1).
    if v_parent is null and not coalesce(has_super_scope(v_org), false) then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    v_title := btrim(coalesce(p_title, ''));
    v_authors := btrim(coalesce(p_authors, ''));
    v_description := nullif(btrim(coalesce(p_description, '')), '');
    if char_length(v_title) not between 1 and 200 then
      perform platform_field_invalid('title');
    end if;
    if char_length(v_authors) not between 1 and 200 then
      perform platform_field_invalid('authors');
    end if;
    if char_length(v_description) > 1000 then
      perform platform_field_invalid('description');
    end if;
    -- The owner is the adder unless another active parent is named (BR131.2).
    v_owner := coalesce(p_owner_parent_id, v_parent);
    if v_owner is null then
      perform platform_field_invalid('owner', 'unknown');
    end if;
    -- BR1.2, BR2.2: read after the standing lock of the owner's family is held.
    v_problem := library_owner_problem(v_owner, v_org);
    if v_problem is not null then
      perform platform_field_invalid('owner', v_problem);
    end if;
    insert into books (organization_id, title, authors, description, owner_parent_id)
    values (v_org, v_title, v_authors, v_description, v_owner)
    returning id into v_id;
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_id);
    return platform_result('success', v_id, null) || jsonb_build_object('version', 1);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- From 20261058. Named: the new owner's family, when another owner is named. A new owner removed first is refused with
-- the existing owner refusal and the book stays as it was (BR2.2).
create or replace function library_book_change(
  p_idempotency_key text, p_book_id uuid, p_expected_version integer,
  p_title text, p_authors text, p_description text, p_owner_parent_id uuid default null
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  c_operation constant text := 'library.book_change';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_book books%rowtype;
  v_title text;
  v_authors text;
  v_description text;
  v_problem text;
  v_owner uuid;
  v_owner_changed boolean;
  v_by_owner boolean;
  v_super boolean;
  v_new_version integer;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', p_book_id::text, p_expected_version::text,
    coalesce(p_title, ''), coalesce(p_authors, ''), coalesce(p_description, ''),
    coalesce(p_owner_parent_id::text, '')), 'UTF8')), 'hex');
  -- BR1.1: the named new owner's family, shared, before any row lock.
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint,
                                        array[platform_named_family_of_parent(p_owner_parent_id)]);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  elsif v_check->>'status' = 'too_many_named' then
    return platform_result('validation', null, 'request_invalid');
  end if;

  begin
    v_book := library_lock_book_for_owner(p_book_id, v_org, false);
    if p_expected_version is null then
      perform platform_field_invalid('expected_version');
    end if;
    if p_expected_version <> v_book.version then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    v_title := btrim(coalesce(p_title, ''));
    v_authors := btrim(coalesce(p_authors, ''));
    v_description := nullif(btrim(coalesce(p_description, '')), '');
    if char_length(v_title) not between 1 and 200 then
      perform platform_field_invalid('title');
    end if;
    if char_length(v_authors) not between 1 and 200 then
      perform platform_field_invalid('authors');
    end if;
    if char_length(v_description) > 1000 then
      perform platform_field_invalid('description');
    end if;
    v_owner := coalesce(p_owner_parent_id, v_book.owner_parent_id);
    v_owner_changed := p_owner_parent_id is not null and p_owner_parent_id is distinct from v_book.owner_parent_id;
    if v_owner_changed then
      -- BR1.2, BR2.2: read after the standing lock of the new owner's family is held.
      v_problem := library_owner_problem(p_owner_parent_id, v_org);
      if v_problem is not null then
        perform platform_field_invalid('owner', v_problem);
      end if;
      -- A new owner who holds the book is refused; a watch of the new owner on it is deleted, so a holder or a watcher
      -- never becomes the owner (BR132.1). The loan row, then the watch rows, are locked ascending.
      perform 1 from loans l where l.book_id = p_book_id and l.returned_at is null for update;
      if exists (select 1 from loans l where l.book_id = p_book_id and l.returned_at is null
                    and l.borrower_parent_id = p_owner_parent_id) then
        perform platform_field_invalid('owner', 'holder_or_owner');
      end if;
      perform 1 from return_watches w where w.book_id = p_book_id and w.parent_id = p_owner_parent_id
       order by w.id for update;
      delete from return_watches where book_id = p_book_id and parent_id = p_owner_parent_id;
    end if;
    v_by_owner := library_caller_owns(v_book.owner_parent_id) and library_owner_has_rights(v_book.owner_parent_id);
    v_super := coalesce(has_super_scope(v_org), false);
    update books
       set title = v_title, authors = v_authors, description = v_description,
           owner_parent_id = v_owner,
           owner_name = case when v_owner_changed then null else owner_name end
     where id = p_book_id
     returning version into v_new_version;
    if v_owner_changed and v_super then
      perform platform_audit_write('library_owner_changed_by_admin', 'book', p_book_id, v_org, null, 'success', null);
    elsif not v_by_owner then
      perform platform_audit_write('library_book_changed_by_admin', 'book', p_book_id, v_org, null, 'success', null);
    end if;
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_book_id);
    return platform_result('success', p_book_id, null) || jsonb_build_object('version', v_new_version);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- From 20261056. Named: the named parent's family. The status of the parent and of the family is read after the entry
-- (the existing person_invalid check), so a parent removed first is refused and the role stays as it was (BR2.3).
create or replace function event_role_save(
  p_idempotency_key text, p_event_id uuid, p_role_id uuid, p_expected_version integer,
  p_name text, p_parent_id uuid, p_person_name text, p_is_organiser boolean
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  c_operation constant text := 'event.role_save';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_event events%rowtype;
  v_role event_roles%rowtype;
  v_name text;
  v_person text;
  v_flag boolean;
  v_was boolean := false;
  v_id uuid;
  v_version integer := 1;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(
    concat_ws('|', p_event_id::text, p_role_id::text, p_expected_version::text, p_name, p_parent_id::text,
              p_person_name, p_is_organiser::text), 'UTF8')), 'hex');
  -- BR1.1: the named parent's family, shared, before any row lock.
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint,
                                        array[platform_named_family_of_parent(p_parent_id)]);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  elsif v_check->>'status' = 'too_many_named' then
    return platform_result('validation', null, 'request_invalid');
  end if;

  begin
    v_event := event_lock_managed(p_event_id, v_org);
    if p_role_id is not null then
      select * into v_role from event_roles r where r.id = p_role_id and r.event_id = p_event_id for update;
      if not found then
        perform platform_field_invalid('role_id', 'not_found');
      end if;
      if p_expected_version is null then
        perform platform_field_invalid('expected_version');
      end if;
      if p_expected_version <> v_role.version then
        perform platform_abort('conflict', 'VERSION_CONFLICT');
      end if;
      v_was := v_role.is_organiser;
    end if;

    v_name := btrim(coalesce(p_name, ''));
    v_person := nullif(btrim(coalesce(p_person_name, '')), '');
    v_flag := coalesce(p_is_organiser, false);
    if char_length(v_name) not between 1 and 100 then
      perform platform_field_invalid('name');
    end if;
    -- Exactly one person (BR105.1).
    if (p_parent_id is not null) = (v_person is not null) then
      perform platform_field_invalid('person', 'person_invalid');
    end if;
    if v_person is not null and char_length(v_person) > 200 then
      perform platform_field_invalid('person_name');
    end if;
    -- BR1.2, BR2.3: read after the standing lock of the named parent's family is held.
    if p_parent_id is not null and not exists (
         select 1 from parents p join families f on f.id = p.family_id and f.status = 'active'
          where p.id = p_parent_id and p.organization_id = v_org and p.status = 'active'
            and p.account_id is not null) then
      perform platform_field_invalid('person', 'person_invalid');
    end if;
    if v_flag and p_parent_id is null then
      perform platform_abort('validation', 'ROLE_ORGANISER_NEEDS_ACCOUNT');
    end if;

    if p_role_id is null then
      perform 1 from event_roles r where r.event_id = p_event_id order by r.id for update;
      if (select count(*) from event_roles r where r.event_id = p_event_id) >= 20 then
        perform platform_field_invalid('roles', 'too_many');
      end if;
      insert into event_roles (organization_id, event_id, name, parent_id, person_name, is_organiser)
      values (v_org, p_event_id, v_name, p_parent_id, v_person, v_flag)
      returning id into v_id;
    else
      update event_roles
         set name = v_name, parent_id = p_parent_id, person_name = v_person, is_organiser = v_flag
       where id = p_role_id;
      v_id := p_role_id;
      v_version := v_role.version + 1;
    end if;
    if v_flag is distinct from v_was then
      perform platform_audit_write(
        case when v_flag then 'event.organiser_marked' else 'event.organiser_unmarked' end,
        'event_role', v_id, v_org, v_event.group_id, 'success', 'event:' || p_event_id::text);
    end if;
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', v_id);
    return platform_result('success', v_id, null) || jsonb_build_object('version', v_version);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- From 20261071. Named: the families of the claimants of the to-dos being pulled, read within the caller's community
-- before the entry (BR1.5). checklist_add_task, which this reaches, already reads the claimant's status and family
-- status again when it makes the claim, after the locks; a claimant removed first leaves the to-do changed, so the
-- version check below refuses the whole pull as outdated and nothing is pulled (BR2.4). No row lock is added only to
-- check standing. More than 50 families can only come from more than 50 to-dos, so the entry's refusal
-- (too_many_named, no lock taken) leads to the existing "more than 50 to-dos" answer, after the same authorization
-- check as before; a request of 50 to-dos or fewer can never reach it (NFR6.8).
create or replace function todo_pull_to_event(
  p_idempotency_key text, p_event_id uuid, p_todo_ids uuid[], p_expected_versions integer[]
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  c_operation constant text := 'todo.pull';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_event events%rowtype;
  v_actor uuid;
  v_named uuid[];
  v_ids uuid[];
  v_versions integer[];
  v_count integer;
  v_i integer;
  v_task todo_tasks%rowtype;
  v_link todo_event_links%rowtype;
  v_locked todo_tasks%rowtype;
  v_ctask uuid;
  v_new_tasks uuid[] := '{}'::uuid[];
  v_new_ctasks uuid[] := '{}'::uuid[];
  v_added integer := 0;
  v_already integer := 0;
  v_carried integer := 0;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200 then
    return platform_result('validation', null, 'idempotency_key_invalid');
  end if;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', p_event_id::text,
                      coalesce(array_to_string(p_todo_ids, ','), ''), coalesce(array_to_string(p_expected_versions, ','), '')),
                      'UTF8')), 'hex');
  select coalesce(array_agg(distinct p.family_id), '{}'::uuid[]) into v_named
    from todo_tasks t join parents p on p.id = t.claimant_parent_id and p.organization_id = v_org
   where t.id = any (coalesce(p_todo_ids, '{}'::uuid[])) and t.organization_id = v_org;
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint, v_named);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  begin
    if p_event_id is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    -- The event is locked first and must be one the caller manages (BR185.1): a coordinator of another group, a parent
    -- and a teacher are refused here, before anything of a to-do task is read.
    v_event := event_lock_managed(p_event_id, v_org);
    if not checklist_event_is_open(v_event) then
      perform platform_abort('conflict', 'EVENT_CLOSED');
    end if;
    if p_todo_ids is null or p_expected_versions is null or cardinality(p_todo_ids) = 0
       or cardinality(p_todo_ids) <> cardinality(p_expected_versions) or array_position(p_todo_ids, null) is not null
       or array_position(p_expected_versions, null) is not null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    if cardinality(p_todo_ids) > 50 or v_check->>'status' = 'too_many_named' then
      perform platform_abort('validation', 'too_many_tasks');
    end if;
    select array_agg(x.id order by x.id), array_agg(x.version order by x.id), count(distinct x.id)
      into v_ids, v_versions, v_count
      from (select i.id, p_expected_versions[i.ord::integer] as version
              from unnest(p_todo_ids) with ordinality as i(id, ord)) x;
    if v_count <> cardinality(v_ids) then
      perform platform_abort('validation', 'request_invalid');
    end if;
    v_actor := coalesce(current_parent_id(), identity_linked_parent());

    -- Each task, ascending: the checklist task is made through U11's function, which locks the checklist rows.
    for v_i in 1 .. cardinality(v_ids) loop
      select * into v_task from todo_tasks t where t.id = v_ids[v_i] and t.organization_id = v_org;
      if not found then
        perform platform_field_invalid('todo_ids', 'not_found');
      end if;
      if v_task.status = 'done' then
        perform platform_abort('conflict', 'TODO_DONE');
      end if;
      select * into v_link from todo_event_links l where l.task_id = v_task.id and l.event_id = p_event_id;
      if found then
        if exists (select 1 from event_checklist_tasks c where c.id = v_link.checklist_task_id and c.event_id = p_event_id) then
          v_already := v_already + 1;
          continue;
        end if;
        -- The checklist task is gone: the old link does not block a new pull (BR185.1).
        delete from todo_event_links where id = v_link.id;
      end if;
      v_ctask := checklist_add_task(
        p_event_id,
        jsonb_build_object('section_title', 'Teendők', 'title', v_task.topic, 'priority', v_task.priority,
                           'materials', left(v_task.materials, 300)),
        v_task.id::text,
        case when v_task.claimant_parent_id is not null
             then jsonb_build_object('parent_id', v_task.claimant_parent_id) end);
      v_new_tasks := v_new_tasks || v_task.id;
      v_new_ctasks := v_new_ctasks || v_ctask;
      if v_task.claimant_parent_id is not null
         and exists (select 1 from checklist_claims c where c.task_id = v_ctask and c.parent_id = v_task.claimant_parent_id) then
        v_carried := v_carried + 1;
      end if;
    end loop;

    -- Then the to-do rows, ascending: a task changed since the screen was loaded fails the whole pull.
    -- A task already on this event's list skips the version check (BR185.1).
    for v_i in 1 .. cardinality(v_ids) loop
      select * into v_locked from todo_tasks t where t.id = v_ids[v_i] for update;
      if v_locked.status = 'done' then
        perform platform_abort('conflict', 'TODO_DONE');
      end if;
      if not (v_ids[v_i] = any (v_new_tasks)) then
        continue;
      end if;
      if v_locked.version <> v_versions[v_i] then
        perform platform_abort('conflict', 'VERSION_CONFLICT');
      end if;
    end loop;

    for v_i in 1 .. cardinality(v_new_tasks) loop
      insert into todo_event_links (task_id, event_id, checklist_task_id) values (v_new_tasks[v_i], p_event_id, v_new_ctasks[v_i]);
      perform todo_history_add(v_new_tasks[v_i], 'pulled_to_event', null, null,
                               case when v_actor is null then 'administrator' else 'parent' end, v_actor, p_event_id);
      v_added := v_added + 1;
    end loop;
    if v_added > 0 then
      perform platform_audit_write('todo.pulled_to_event', 'event', p_event_id, v_org, v_event.group_id, 'success',
                                   'added:' || v_added::text);
    end if;
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_event_id);
    return platform_result('success', p_event_id, null)
      || jsonb_build_object('added', v_added, 'already_on_list', v_already, 'claimants_carried', v_carried);
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- From 20261051. Named, for a grant that is added: the subject account's parent's family and the family scope (BR1.5).
-- After the entry, a grant is added only to an account that is not deactivated and whose parent record and family, if it
-- has them, are active, and a parent role only in a family that is active (BR2.5). A removed person's account is
-- deactivated by the removal and an account that is already gone answers like a missing one, so no role can be given to
-- a person being removed at that moment or already removed (FR1.7). Revoking is unchanged.
create or replace function grant_change(
  p_idempotency_key text, p_change text, p_subject_id uuid, p_role text, p_scope_type text, p_scope_id uuid
) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_operation text;
  v_action text;
  v_org uuid;
  v_subject_org uuid;
  v_subject_status text;
  v_fingerprint text;
  v_check jsonb;
  v_group uuid;
  v_grant app_role_grants%rowtype;
  v_family_org uuid;
  v_named uuid[] := '{}'::uuid[];
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 1 and 200
     or p_change is null or p_change not in ('add', 'revoke') then
    return platform_result('validation', null, 'request_invalid');
  end if;
  v_operation := 'grant.' || p_change;
  v_action := case p_change when 'add' then 'role.grant' else 'role.revoke' end;
  v_org := identity_actor_organization();
  v_fingerprint := encode(sha256(convert_to(
    concat_ws('|', p_change, p_subject_id::text, p_role, p_scope_type, p_scope_id::text), 'UTF8')), 'hex');
  if p_change = 'add' then
    select coalesce(array_agg(distinct x.family_id), '{}'::uuid[]) into v_named
      from (select p.family_id from parents p
             where p.account_id = p_subject_id and p.organization_id = v_org
            union all
            select p_scope_id where p_scope_type = 'family' and p_scope_id is not null) x
     where x.family_id is not null;
  end if;
  v_check := platform_idempotency_check(v_operation, p_idempotency_key, v_fingerprint, v_named);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed');
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  elsif v_check->>'status' = 'too_many_named' then
    return platform_result('validation', null, 'request_invalid');
  end if;

  v_group := identity_scope_group(v_org, p_scope_type, p_scope_id);
  if not identity_can_manage_scope(v_org, p_role, p_scope_type, p_scope_id) then
    return identity_deny(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
      coalesce(p_subject_id, platform_system_account()), v_org, v_group, 'grant_' || p_change);
  end if;
  -- BR41.7: the group-admin right is given and taken only by the coordinator actions of U4.
  if p_role = 'group_admin' then
    return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
      coalesce(p_subject_id, platform_system_account()), v_org, v_group, 'validation', null,
      'GRANT_USE_COORDINATOR_ACTION', null);
  end if;
  select a.organization_id, a.status into v_subject_org, v_subject_status from accounts a where a.id = p_subject_id;
  -- An account of another organization answers exactly like a missing one.
  if p_subject_id is null or v_subject_org is distinct from v_org then
    return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
      coalesce(p_subject_id, platform_system_account()), v_org, null, 'validation', null, 'account_not_found', null);
  end if;
  if p_role is null or p_scope_type is null or p_scope_id is null
     or not ((p_role = 'parent' and p_scope_type = 'family')
          or (p_role in ('kindergarten_teacher', 'super_admin') and p_scope_type = 'organization' and p_scope_id = v_org)) then
    return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
      p_subject_id, v_org, null, 'validation', null, 'grant_invalid', null);
  end if;

  if p_change = 'add' then
    if p_scope_type = 'family' then
      select f.organization_id into v_family_org from families f where f.id = p_scope_id;
      if v_family_org is distinct from v_org then
        return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
          p_subject_id, v_org, null, 'validation', null, 'scope_not_found', null);
      end if;
      -- BR1.2, BR2.5: read after the standing locks of the scope's family and the subject's family are held.
      if exists (select 1 from families f where f.id = p_scope_id and f.status <> 'active') then
        return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
          p_subject_id, v_org, null, 'validation', null, 'scope_not_found', null);
      end if;
    end if;
    if v_subject_status = 'deactivated'
       or exists (select 1 from parents p join families f on f.id = p.family_id
                   where p.account_id = p_subject_id and (p.status <> 'active' or f.status <> 'active')) then
      return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
        p_subject_id, v_org, null, 'validation', null, 'account_not_found', null);
    end if;
    begin
      insert into app_role_grants (subject_id, role, scope_type, scope_id, organization_id, granted_by_account_id)
      values (p_subject_id, p_role, p_scope_type, p_scope_id, v_org, auth.uid());
    exception when unique_violation then
      return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
        p_subject_id, v_org, v_group, 'conflict', null, 'grant_exists', null);
    end;
  else
    if p_role = 'super_admin' then
      -- Under the row lock: the last active super admin of an organization cannot be removed.
      if identity_lock_super_admins(v_org) <= 1 and exists (
           select 1 from app_role_grants g where g.subject_id = p_subject_id and g.role = 'super_admin'
              and g.organization_id = v_org and g.revoked_at is null
              and (select a.status from accounts a where a.id = g.subject_id) = 'active') then
        return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
          p_subject_id, v_org, null, 'conflict', null, 'last_super_admin', null);
      end if;
    end if;
    update app_role_grants set revoked_at = now()
     where subject_id = p_subject_id and role = p_role and scope_type = p_scope_type
       and scope_id = p_scope_id and organization_id = v_org and revoked_at is null
    returning * into v_grant;
    if not found then
      return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
        p_subject_id, v_org, v_group, 'validation', null, 'grant_not_found', null);
    end if;
  end if;

  perform identity_bump_authorization_version(p_subject_id);
  return platform_finish_operation(v_operation, p_idempotency_key, v_fingerprint, v_action, 'account',
    p_subject_id, v_org, v_group, 'success', p_subject_id, null, 'grant:' || p_role);
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 4. Complete clean-up sets (D2, BR3.1, BR4.5): the steps that choose their rows by reading and then lock them. Each
--    chooses, locks and chooses again until the locked set is the set there is (at most five rounds, then the whole
--    removal is refused with VERSION_CONFLICT and nothing is changed). The marker is a digest of the chosen rows.
-- ---------------------------------------------------------------------------------------------------

-- From 20261073. The events step: roles, sign-ups and offers of the subject, with the events they belong to.
create or replace function events_removal_apply(p_subject_kind text, p_subject_id uuid) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_org uuid;
  v_parents uuid[];
  v_family uuid;
  v_names text[];
  v_events uuid[];
  v_marker text;
  v_locked text;
  v_tries integer := 0;
  v_count integer := 0;
  v_rows integer;
begin
  if p_subject_kind = 'parent' then
    select p.organization_id into v_org from parents p where p.id = p_subject_id;
    if not found then
      return jsonb_build_object('to_clear', 0, 'to_flag', 0);
    end if;
    v_parents := array[p_subject_id];
  elsif p_subject_kind = 'family' then
    select f.organization_id into v_org from families f where f.id = p_subject_id;
    if not found then
      return jsonb_build_object('to_clear', 0, 'to_flag', 0);
    end if;
    v_family := p_subject_id;
    select coalesce(array_agg(p.id order by p.id), '{}'::uuid[]) into v_parents from parents p where p.family_id = p_subject_id;
  else
    return jsonb_build_object('to_clear', 0, 'to_flag', 0);
  end if;
  select coalesce(array_agg(p.display_name), '{}'::text[]) into v_names from parents p where p.id = any (v_parents);

  -- BR3.1: the events touched, locked ascending; then their roles, sign-ups and offers, each by ascending id (BR122.1).
  -- Choose, lock, choose again, until the rows locked are the rows there are.
  loop
    select coalesce(array_agg(distinct x.event_id order by x.event_id), '{}'::uuid[]),
           md5(coalesce(string_agg(x.k, ',' order by x.k), ''))
      into v_events, v_marker
      from (
        select s.event_id, 's:' || s.id::text as k from event_signups s
         where s.parent_id = any (v_parents) or (v_family is not null and s.family_id = v_family)
        union all
        select o.event_id, 'o:' || o.id::text from food_offers o where o.parent_id = any (v_parents)
        union all
        select r.event_id, 'r:' || r.id::text from event_roles r
         where r.parent_id = any (v_parents) or r.person_name = any (v_names)
      ) x;
    exit when v_marker = v_locked;
    v_tries := v_tries + 1;
    if v_tries > 5 then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    perform 1 from events e where e.id = any (v_events) order by e.id for update;
    perform 1 from event_roles r
     where r.event_id = any (v_events) and (r.parent_id = any (v_parents) or r.person_name = any (v_names))
     order by r.id for update;
    perform 1 from event_signups s
     where s.event_id = any (v_events)
       and (s.parent_id = any (v_parents) or (v_family is not null and s.family_id = v_family))
     order by s.id for update;
    perform 1 from food_offers o where o.event_id = any (v_events) and o.parent_id = any (v_parents) order by o.id for update;
    v_locked := v_marker;
  end loop;

  update event_roles
     set parent_id = null, is_organiser = false,
         person_name = case when person_name = any (v_names) then null else person_name end
   where parent_id = any (v_parents) or person_name = any (v_names);
  get diagnostics v_rows = row_count;
  v_count := v_count + v_rows;
  update event_signups set parent_id = null, family_id = null, note = null
   where parent_id = any (v_parents) or (v_family is not null and family_id = v_family);
  get diagnostics v_rows = row_count;
  v_count := v_count + v_rows;
  update food_offers set parent_id = null, text = '—' where parent_id = any (v_parents);
  get diagnostics v_rows = row_count;
  v_count := v_count + v_rows;

  perform platform_audit_write('event.removal_applied', p_subject_kind, p_subject_id, v_org, null, 'success', null);
  return jsonb_build_object('to_clear', v_count, 'to_flag', 0);
end $$;

-- From 20261058. The library step: the family row is taken in the no-key-update mode (BR4.3), then the books, loans and
-- watches of the subject by the same choose, lock, choose again loop.
create or replace function library_removal_apply(p_subject_kind text, p_subject_id uuid) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_org uuid;
  v_parents uuid[];
  v_family uuid;
  v_books uuid[];
  v_marker text;
  v_locked text;
  v_tries integer := 0;
  v_held uuid[];
  v_count integer := 0;
  v_rows integer;
begin
  if p_subject_kind = 'parent' then
    select p.organization_id, p.family_id into v_org, v_family from parents p where p.id = p_subject_id;
    if not found then
      return jsonb_build_object('to_clear', 0, 'to_flag', 0, 'held_loan_ids', '[]'::jsonb);
    end if;
    v_parents := array[p_subject_id];
  elsif p_subject_kind = 'family' then
    select f.organization_id into v_org from families f where f.id = p_subject_id;
    if not found then
      return jsonb_build_object('to_clear', 0, 'to_flag', 0, 'held_loan_ids', '[]'::jsonb);
    end if;
    v_family := p_subject_id;
    select coalesce(array_agg(p.id order by p.id), '{}'::uuid[]) into v_parents from parents p where p.family_id = p_subject_id;
  else
    return jsonb_build_object('to_clear', 0, 'to_flag', 0, 'held_loan_ids', '[]'::jsonb);
  end if;

  -- The family first (taking a row this transaction already holds is harmless), in the weakest mode that still stops
  -- status changes (BR4.3); then every affected book ascending, then its loans and watches, until the rows locked are
  -- the rows there are (BR3.1).
  perform 1 from families f where f.id = v_family for no key update;
  loop
    select coalesce(array_agg(distinct x.book_id order by x.book_id), '{}'::uuid[]),
           md5(coalesce(string_agg(x.k, ',' order by x.k), ''))
      into v_books, v_marker
      from (
        select b.id as book_id, 'b:' || b.id::text as k from books b where b.owner_parent_id = any (v_parents)
        union all
        select w.book_id, 'w:' || w.id::text from return_watches w where w.parent_id = any (v_parents)
        union all
        select l.book_id, 'l:' || l.id::text from loans l
         where l.borrower_parent_id = any (v_parents) or (p_subject_kind = 'family' and l.borrower_family_id = v_family)
      ) x;
    exit when v_marker = v_locked;
    v_tries := v_tries + 1;
    if v_tries > 5 then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;
    perform 1 from books b where b.id = any (v_books) order by b.id for update;
    perform 1 from loans l
     where l.book_id = any (v_books)
       and (l.borrower_parent_id = any (v_parents) or (p_subject_kind = 'family' and l.borrower_family_id = v_family))
     order by l.id for update;
    perform 1 from return_watches w where w.book_id = any (v_books) and w.parent_id = any (v_parents) order by w.id for update;
    v_locked := v_marker;
  end loop;

  select coalesce(array_agg(l.id order by l.id), '{}'::uuid[]) into v_held
    from loans l
   where l.returned_at is null
     and (l.borrower_parent_id = any (v_parents) or (p_subject_kind = 'family' and l.borrower_family_id = v_family));

  delete from return_watches where parent_id = any (v_parents);
  get diagnostics v_rows = row_count;
  v_count := v_count + v_rows;
  update loans set borrower_parent_id = null, borrower_family_id = null
   where returned_at is not null
     and (borrower_parent_id = any (v_parents) or (p_subject_kind = 'family' and borrower_family_id = v_family));
  get diagnostics v_rows = row_count;
  v_count := v_count + v_rows;
  update books set owner_parent_id = null where owner_parent_id = any (v_parents);
  get diagnostics v_rows = row_count;
  v_count := v_count + v_rows;

  perform platform_audit_write('library_removal_applied', p_subject_kind, p_subject_id, v_org, null, 'success',
                               'cleared:' || v_count::text || ':flagged:' || cardinality(v_held)::text);
  return jsonb_build_object('to_clear', v_count, 'to_flag', cardinality(v_held), 'held_loan_ids', to_jsonb(v_held));
end $$;

-- From 20261073. Only the lock mode changes (BR4.3): the family row is taken in the no-key-update mode.
create or replace function recurring_duties_removal_apply(p_subject_kind text, p_subject_id uuid) returns jsonb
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
    update recurring_occurrences set skipped_reason = '—'
     where skipped_by_parent_id = any (v_parents) and skipped_reason not in ('kikapcsolva', '—');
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

-- From 20261073. The duty-change step: the duties and places of the family's open requests are locked by the choose,
-- lock, choose again loop (BR3.1, BR4.5). The pass of lifecycle_lock_duties_and_places holds them all already, so this
-- takes no new wait; it is the second guard that does not depend on that pass.
create or replace function dutychanges_removal_apply(p_subject_kind text, p_subject_id uuid) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_preview jsonb := dutychanges_removal_preview(p_subject_kind, p_subject_id);
  v_parents uuid[];
  v_accounts uuid[];
  v_family uuid;
  v_row record;
  v_req change_requests%rowtype;
  v_tasks uuid[];
  v_places uuid[];
  v_marker text;
  v_locked text;
  v_tries integer := 0;
begin
  if p_subject_kind = 'family' then
    v_family := p_subject_id;
    select coalesce(array_agg(p.id), '{}'::uuid[]), coalesce(array_agg(p.account_id) filter (where p.account_id is not null), '{}'::uuid[])
      into v_parents, v_accounts from parents p where p.family_id = p_subject_id;
  elsif p_subject_kind = 'parent' then
    select coalesce(array_agg(p.id), '{}'::uuid[]), coalesce(array_agg(p.account_id) filter (where p.account_id is not null), '{}'::uuid[])
      into v_parents, v_accounts from parents p where p.id = p_subject_id;
  else
    return v_preview;
  end if;

  if v_family is not null then
    loop
      select coalesce(array_agg(distinct s.t) filter (where s.t is not null), '{}'::uuid[]),
             coalesce(array_agg(distinct s.p) filter (where s.p is not null), '{}'::uuid[]),
             md5(coalesce(string_agg(distinct s.rid::text, ',' order by s.rid::text), ''))
        into v_tasks, v_places, v_marker
        from (select r.id as rid, unnest(array[r.source_task_id, r.target_task_id]) as t,
                     unnest(array[r.assignment_id, r.target_assignment_id]) as p
                from change_requests r
               where r.status = 'open' and (r.source_family_id = v_family or r.target_family_id = v_family)) s;
      exit when v_marker = v_locked;
      v_tries := v_tries + 1;
      if v_tries > 5 then
        perform platform_abort('conflict', 'VERSION_CONFLICT');
      end if;
      perform dutychanges_lock(v_tasks, v_places);
      v_locked := v_marker;
    end loop;
    for v_row in
      select r.id, r.assignment_id, r.target_assignment_id, r.source_task_id, r.target_task_id
        from change_requests r
       where r.status = 'open' and (r.source_family_id = v_family or r.target_family_id = v_family)
       order by r.id
    loop
      perform dutychanges_lock(array_remove(array[v_row.source_task_id, v_row.target_task_id], null),
                               array_remove(array[v_row.assignment_id, v_row.target_assignment_id], null));
      select * into v_req from change_requests where id = v_row.id for update;
      if v_req.status <> 'open' then
        continue;
      end if;
      perform dutychanges_end_request(v_req.id, 'cancelled', 'family_removed');
      if v_req.kind = 'swap' then
        perform dutychanges_notify(case when v_req.source_family_id = v_family then v_req.target_family_id
                                        else v_req.source_family_id end, 'swap_cancelled', v_req.id);
      end if;
    end loop;
    update change_requests set reason = null
     where (source_family_id = v_family or target_family_id = v_family) and reason is not null;
  end if;
  update change_requests set reason = null where requested_by_parent_id = any (v_parents) and reason is not null;
  update change_requests set requested_by_parent_id = null
   where status <> 'open' and requested_by_parent_id = any (v_parents);
  update change_requests set decided_by_account_id = null where decided_by_account_id = any (v_accounts);
  return v_preview;
end $$;

-- From 20261062. The daily expiry run: the open requests whose earlier duty has started are chosen, their duties and
-- places locked, and the choice made again, until the two agree (BR4.5), at most five rounds. A set that never becomes
-- stable ends the run with a conflict (serialisation failure) and nothing half done; the next scheduled run repeats it.
create or replace function dutychanges_swap_expiry_check(p_now timestamptz) returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_row record;
  v_req change_requests%rowtype;
  v_n integer;
  v_created integer := 0;
  v_skipped integer := 0;
  v_tasks uuid[];
  v_places uuid[];
  v_marker text;
  v_locked text;
  v_tries integer := 0;
begin
  loop
    select coalesce(array_agg(distinct s.t) filter (where s.t is not null), '{}'::uuid[]),
           coalesce(array_agg(distinct s.p) filter (where s.p is not null), '{}'::uuid[]),
           md5(coalesce(string_agg(distinct s.rid::text, ',' order by s.rid::text), ''))
      into v_tasks, v_places, v_marker
      from (select r.id as rid, unnest(array[r.source_task_id, r.target_task_id]) as t,
                   unnest(array[r.assignment_id, r.target_assignment_id]) as p
              from change_requests r
              join tasks st on st.id = r.source_task_id
              left join tasks tt on tt.id = r.target_task_id
             where r.status = 'open' and least(st.starts_at, coalesce(tt.starts_at, st.starts_at)) <= v_now) s;
    exit when v_marker = v_locked;
    v_tries := v_tries + 1;
    if v_tries > 5 then
      raise exception 'duty changes: the requests to expire keep changing' using errcode = '40001';
    end if;
    perform dutychanges_lock(v_tasks, v_places);
    v_locked := v_marker;
  end loop;
  for v_row in
    select r.id, r.assignment_id, r.target_assignment_id, r.source_task_id, r.target_task_id
      from change_requests r
      join tasks st on st.id = r.source_task_id
      left join tasks tt on tt.id = r.target_task_id
     where r.status = 'open' and least(st.starts_at, coalesce(tt.starts_at, st.starts_at)) <= v_now
     order by r.id
  loop
    perform dutychanges_lock(array_remove(array[v_row.source_task_id, v_row.target_task_id], null),
                             array_remove(array[v_row.assignment_id, v_row.target_assignment_id], null));
    select * into v_req from change_requests where id = v_row.id for update;
    if v_req.status <> 'open' then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    if v_req.kind = 'swap' then
      perform dutychanges_end_request(v_req.id, 'expired', 'earlier_duty_started');
      v_n := dutychanges_notify(v_req.source_family_id, 'swap_expired', v_req.id)
           + dutychanges_notify(v_req.target_family_id, 'swap_expired', v_req.id);
    else
      perform dutychanges_end_request(v_req.id, 'expired', 'duty_started');
      v_n := dutychanges_notify(v_req.source_family_id, 'cancellation_decided', v_req.id);
    end if;
    if v_n > 0 then
      v_created := v_created + v_n;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;
  return jsonb_build_object('created', v_created, 'skipped', v_skipped);
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 5. The removals take the one lock order (D3, D4; BR4.1 to BR4.3). The family row and, for a parent removed alone, the
--    parent row are taken in the no-key-update mode: it still stops every other change of the row and every shared
--    read lock taken to check standing (such as the family share lock of the to-do and spreadsheet-load commands), but
--    does not wait for the key-share lock a reference check takes. The removal changes no key of these rows, so the
--    weaker mode loses nothing. Every duty and then every place the removal will touch is locked in one pass right after
--    the family row, before the steps; the steps then lock only rows already held.
-- ---------------------------------------------------------------------------------------------------

-- From 20261073. A parent removed on their own: the family row, then every duty and place of the family in one pass,
-- then the account and the parent row (other rows come after places, BR4.1).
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
      'groups_left_without_coordinator', v_groups, 'audit_event_id', v_audit);
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_parent_id);
    perform lifecycle_store_result_details(c_operation, p_idempotency_key, v_result);
    return platform_result('success', p_parent_id, null) || v_result;
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- From 20261073. A family removed: the family row, then every duty and place of the family and of its open requests in
-- one pass after the version checks (where the family's places were locked before), then the steps.
create or replace function family_archive_core(p_idempotency_key text, p_family_id uuid, p_expected_version integer)
returns jsonb
language plpgsql security definer set search_path from current set lock_timeout = '5s'
as $$
declare
  c_operation constant text := 'family.archive';
  v_org uuid;
  v_fingerprint text;
  v_check jsonb;
  v_detail text;
  v_family families%rowtype;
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
  if not lifecycle_lock_standing(v_org, 'family', p_family_id) then
    return platform_result('denied', null, 'session_inactive');
  end if;
  v_fingerprint := encode(sha256(convert_to(concat_ws('|', p_family_id::text, p_expected_version::text), 'UTF8')), 'hex');
  v_check := platform_idempotency_check(c_operation, p_idempotency_key, v_fingerprint);
  if v_check->>'status' = 'replay' then
    return platform_result(v_check->>'state', (v_check->>'reference')::uuid, 'replayed')
      || lifecycle_stored_result_details(c_operation, p_idempotency_key);
  elsif v_check->>'status' = 'conflict' then
    return platform_result('conflict', null, 'idempotency_key_reused');
  end if;

  begin
    if p_family_id is null then
      perform platform_abort('validation', 'request_invalid');
    end if;
    -- A family of another organization answers exactly like a missing one.
    perform 1 from families where id = p_family_id and organization_id = v_org;
    if not found then
      perform platform_abort('validation', 'family_not_found');
    end if;
    if not directory_reaches_family(v_org, p_family_id) then
      perform platform_abort('denied', 'authorization_denied');
    end if;
    v_refusal := lifecycle_removal_refusal('family', p_family_id, v_org);
    if v_refusal is not null then
      perform platform_abort('conflict', v_refusal);
    end if;

    -- BR4.3: the family row in the no-key-update mode.
    select * into v_family from families where id = p_family_id for no key update;
    if not found then
      perform platform_abort('validation', 'family_not_found');
    end if;
    if p_expected_version is null then
      perform platform_field_invalid('expected_version');
    end if;
    if v_family.version <> p_expected_version or v_family.status = 'archived' then
      perform platform_abort('conflict', 'VERSION_CONFLICT');
    end if;

    -- BR4.1, BR4.2: every duty ascending, then every place ascending, of the family and of every open request that
    -- involves it, until the set that was locked is the set there is (BR3.1).
    perform lifecycle_lock_duties_and_places(p_family_id, true);

    v_accounts := lifecycle_subject_accounts('family', p_family_id);
    v_groups := working_groups_sole_coordinator_groups('family', p_family_id);
    v_steps := lifecycle_removal_apply('family', p_family_id);
    v_audit := platform_audit_write('lifecycle.family_removed', 'family', p_family_id, v_org, null, 'success',
                                    lifecycle_audit_details(v_steps, cardinality(v_accounts)));

    v_result := jsonb_build_object(
      'version', (select f.version from families f where f.id = p_family_id),
      'removed_places', (select (s->>'to_clear')::integer from jsonb_array_elements(v_steps) s
                          where s->>'block' = 'duties'),
      'ended_account_ids', to_jsonb(v_accounts), 'steps', v_steps,
      'groups_left_without_coordinator', v_groups, 'audit_event_id', v_audit);
    perform platform_idempotency_store(c_operation, p_idempotency_key, v_fingerprint, 'success', p_family_id);
    perform lifecycle_store_result_details(c_operation, p_idempotency_key, v_result);
    return platform_result('success', p_family_id, null) || v_result;
  exception when sqlstate 'U3R00' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail::jsonb;
  end;
end $$;

-- From 20261073. The later run on an archived family: the same one pass over duties and places, and the family row in
-- the no-key-update mode. The wrapper takes the family row in that mode too, before the core.
create or replace function lifecycle_run_core(
  p_idempotency_key text, p_family_id uuid, p_expected_version integer, p_confirmed boolean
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
      -- scoped to the family and the record of its one-off load go too.
      delete from app_role_grants where scope_type = 'family' and scope_id = p_family_id;
      delete from migration_loads where family_id = p_family_id;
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
  p_idempotency_key text, p_family_id uuid, p_expected_version integer, p_confirmed boolean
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
  v_result := lifecycle_run_core(p_idempotency_key, p_family_id, p_expected_version, p_confirmed);
  if v_result->>'state' = 'success' and v_result->>'code' is distinct from 'replayed' then
    perform notification_after_lifecycle(p_family_id, v_parents);
    foreach v_account in array v_accounts loop
      perform identity_bump_authorization_version(v_account);
    end loop;
  end if;
  return v_result;
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 6. Function rights (NFR5.4). Every new or replaced function starts with no rights and is then given exactly what it
--    had: the helpers, the steps and the new entry stay with nobody (the three-input entry has no rights either); the
--    recurring step keeps the service-role right; the commands go to signed-in accounts, which check their caller
--    themselves.
-- ---------------------------------------------------------------------------------------------------
revoke all on function
  platform_idempotency_check(text, text, text, uuid[]),
  platform_named_family_of_parent(uuid),
  lifecycle_removal_lock_set(uuid, boolean),
  lifecycle_lock_duties_and_places(uuid, boolean),
  duty_reassign(text, uuid, integer, uuid),
  library_book_add(text, text, text, text, uuid),
  library_book_change(text, uuid, integer, text, text, text, uuid),
  event_role_save(text, uuid, uuid, integer, text, uuid, text, boolean),
  todo_pull_to_event(text, uuid, uuid[], integer[]),
  grant_change(text, text, uuid, text, text, uuid),
  events_removal_apply(text, uuid),
  library_removal_apply(text, uuid),
  recurring_duties_removal_apply(text, uuid),
  dutychanges_removal_apply(text, uuid),
  dutychanges_swap_expiry_check(timestamptz),
  parent_remove(text, uuid, integer),
  family_archive_core(text, uuid, integer),
  lifecycle_run_core(text, uuid, integer, boolean),
  lifecycle_run(text, uuid, integer, boolean)
  from public, anon, authenticated, service_role;
grant execute on function
  recurring_duties_removal_apply(text, uuid)
  to service_role;
grant execute on function
  duty_reassign(text, uuid, integer, uuid),
  library_book_add(text, text, text, text, uuid),
  library_book_change(text, uuid, integer, text, text, text, uuid),
  event_role_save(text, uuid, uuid, integer, text, uuid, text, boolean),
  todo_pull_to_event(text, uuid, uuid[], integer[]),
  grant_change(text, text, uuid, text, text, uuid),
  parent_remove(text, uuid, integer),
  lifecycle_run(text, uuid, integer, boolean)
  to authenticated;

commit;
