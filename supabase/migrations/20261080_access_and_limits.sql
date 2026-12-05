begin;

-- ---------------------------------------------------------------------------------------------------
-- U4 Access, privacy and helper limit (FR9.1 to FR9.3, FR10.1, FR10.2). Forward-only: nothing already applied is
-- edited; the two changed read functions are replaced here, each starting from its latest body (event_get from
-- 20261056, checklist_get from 20261067). FR8 (the coordinator rule) needs no change and is pinned by tests.
--   1. Notes are private (BR2.1, BR2.4): event_get and checklist_get return a sign-up or claim note only to a member of
--      the writer's family, to the event's organising team (checklist_in_team: edit rights, which the super admin
--      always has, or the event's organiser list including event-role organisers) and so to the super admin. Anyone
--      else gets the same row with no note, exactly like a row without one (BR2.2, Q1 A). The caller's family and the
--      team flag are computed once per read; per row only a comparison is added and no lock is taken (P1). The tables
--      themselves stay closed: row-level security on, no read policy (BR2.3).
--   2. The helper limit is held by the database on every write path (BR3.1 to BR3.3), as a backstop behind the
--      functions' own checks, which still answer first and unchanged (BR3.4). Both guards raise through
--      platform_abort, so a calling function answers with its normal envelope.
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- 1a. event_get (from 20261056): the sign-up note goes only to the writer's family, the organising team or the super
--     admin (BR2.1). v_note_family is the family of the caller's linked active parent (empty for a teacher, or for a
--     super admin without a parent record); a missing family on either side never matches (NFR5.2).
-- ---------------------------------------------------------------------------------------------------
create or replace function event_get(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
  v_event events%rowtype;
  v_group_name text;
  v_parent uuid;
  v_family uuid;
  v_note_family uuid;
  v_note_team boolean;
  v_notices jsonb;
  v_roles jsonb;
  v_signups jsonb;
  v_food jsonb;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if not can_read_community() then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  v_org := identity_actor_organization();
  select * into v_event from events e where e.id = p_event_id and e.organization_id = v_org;
  if not found then
    return platform_result('denied', null, 'EVENT_UNAVAILABLE');
  end if;
  select g.name into v_group_name from groups g where g.id = v_event.group_id;
  v_parent := current_parent_id();
  v_family := current_family_id();
  -- Who may read the notes (BR2.1), worked out once for the whole read (P1).
  select p.family_id into v_note_family from parents p where p.id = identity_linked_parent();
  v_note_team := coalesce(checklist_in_team(v_event, v_parent), false);

  select coalesce(jsonb_agg(jsonb_build_object('position', n.position, 'text', n.text) order by n.position), '[]'::jsonb)
    into v_notices from event_notices n where n.event_id = p_event_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'name', r.name, 'is_organiser', r.is_organiser, 'version', r.version,
           'kind', case when r.parent_id is not null then 'parent' when r.person_name is not null then 'typed' else 'former' end,
           'parent_id', r.parent_id,
           'display_name', case when r.parent_id is not null then coalesce(parent_display_name(r.parent_id), 'korábbi tag')
                                when r.person_name is not null then r.person_name
                                else 'korábbi tag' end)
         order by r.created_at, r.id), '[]'::jsonb)
    into v_roles from event_roles r where r.event_id = p_event_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'parent_display_name', coalesce(parent_display_name(s.parent_id), 'korábbi tag'),
           'family_display_name', coalesce(family_display_name(s.family_id), 'korábbi tag'),
           'note', case when v_note_team or (v_note_family is not null and s.family_id = v_note_family)
                        then s.note end,
           'chosen_at', s.chosen_at, 'version', s.version,
           'is_own', v_parent is not null and s.parent_id is not distinct from v_parent)
         order by s.created_at, s.id), '[]'::jsonb)
    into v_signups from event_signups s where s.event_id = p_event_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'category', c.category,
           'offers', coalesce((select jsonb_agg(jsonb_build_object(
                        'id', o.id, 'parent_display_name', coalesce(parent_display_name(o.parent_id), 'korábbi tag'),
                        'text', o.text, 'has_milk', o.has_milk, 'has_egg', o.has_egg, 'has_garlic', o.has_garlic,
                        'version', o.version,
                        'is_own', v_parent is not null and o.parent_id is not distinct from v_parent)
                      order by o.created_at, o.id)
                       from food_offers o where o.event_id = p_event_id and o.category = c.category), '[]'::jsonb))
         order by c.position), '[]'::jsonb)
    into v_food
    from unnest(array['spreads', 'bread', 'free_from', 'savoury', 'sweet', 'drinks', 'vegetables_fruit', 'other'])
         with ordinality as c(category, position);

  return platform_result('success', p_event_id, null) || jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event.id, 'title', v_event.title, 'location', v_event.location,
      'starts_at', v_event.starts_at, 'ends_at', v_event.ends_at, 'status', v_event.status,
      'is_finished', v_event.ends_at <= now(), 'is_open', v_event.status = 'planned' and v_event.ends_at > now(),
      'group_id', v_event.group_id, 'group_name', v_group_name, 'is_summer', v_event.is_summer,
      'signup_deadline', v_event.signup_deadline, 'notice_lead_days', v_event.notice_lead_days,
      'food_signup_on', v_event.food_signup_on, 'tale', v_event.tale, 'version', v_event.version),
    'notices', v_notices,
    'roles', v_roles,
    'signups', v_signups,
    'food', jsonb_build_object('on', v_event.food_signup_on, 'categories', v_food),
    'caller', jsonb_build_object(
      'can_manage', coalesce(has_core_scope(v_org, v_event.group_id), false),
      'can_sign_up', v_parent is not null and v_family is not null));
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 1b. checklist_get (from 20261067): a claim's note goes only to the claimant's family or the organising team, which
--     includes the super admin (BR2.4). A typed-name claim has no family, so only the team reads its note. The team
--     value is the one the read already computes; counts, names, is_own, can_remove and the can flags are unchanged.
-- ---------------------------------------------------------------------------------------------------
create or replace function checklist_get(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
  v_parent uuid;
  v_family uuid;
  v_note_family uuid;
  v_event events%rowtype;
  v_head event_checklists%rowtype;
  v_team boolean;
  v_open boolean;
  v_finished boolean;
  v_sections jsonb;
  v_all_done boolean;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if not can_read_community() then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  v_org := identity_actor_organization();
  select * into v_event from events e where e.id = p_event_id and e.organization_id = v_org;
  if not found then
    return platform_result('denied', null, 'EVENT_UNAVAILABLE');
  end if;
  v_parent := current_parent_id();
  v_family := current_family_id();
  v_team := checklist_in_team(v_event, v_parent);
  -- The family whose own claim notes the caller reads (BR2.4), worked out once for the whole read (P1).
  select p.family_id into v_note_family from parents p where p.id = identity_linked_parent();
  v_open := checklist_event_is_open(v_event);
  v_finished := v_event.ends_at <= now();
  select * into v_head from event_checklists h where h.event_id = p_event_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'position', s.position, 'title', s.title, 'kind', s.kind, 'version', s.version,
           'tasks', coalesce((
             select jsonb_agg(jsonb_build_object(
               'id', t.id, 'position', t.position, 'title', t.title, 'place', t.place, 'props', t.props,
               'priority', t.priority, 'materials', t.materials, 'tip', t.tip, 'deadline', t.deadline,
               'summer_only', t.summer_only, 'helpers_needed', t.helpers_needed, 'time_matters', t.time_matters,
               'source_ref', case when v_team then t.source_ref end, 'version', t.version,
               'helpers_taken', (select count(*) from checklist_claims c where c.task_id = t.id),
               'done', case when t.done_at is null then null else jsonb_build_object(
                         'at', t.done_at,
                         'by_display_name', coalesce(parent_display_name(t.done_by_parent_id), 'korábbi tag'),
                         'is_own', v_parent is not null and t.done_by_parent_id = v_parent) end,
               'claims', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'id', c.id, 'version', c.version,
                          'parent_display_name', case when c.typed_name is null
                                then coalesce(parent_display_name(c.parent_id), 'korábbi tag') end,
                          'family_display_name', case when c.typed_name is null
                                then coalesce(family_display_name(c.family_id), 'korábbi tag') end,
                          'typed_name', c.typed_name,
                          'note', case when coalesce(v_team, false)
                                            or (v_note_family is not null and c.family_id = v_note_family)
                                       then c.note end,
                          'chosen_at', c.chosen_at,
                          'outside_event', c.chosen_at is not null
                                and (c.chosen_at < v_event.starts_at or c.chosen_at > v_event.ends_at),
                          'is_own', v_parent is not null and c.parent_id = v_parent,
                          'can_remove', t.done_at is null
                                and ((v_parent is not null and c.parent_id = v_parent and not v_finished)
                                     or (v_team and v_open)))
                        order by c.created_at, c.id)
                   from checklist_claims c where c.task_id = t.id), '[]'::jsonb),
               'can', jsonb_build_object(
                 'claim', v_parent is not null and v_family is not null and v_open and t.done_at is null
                          and s.kind in ('parents', 'organisers')
                          and (select count(*) from checklist_claims c where c.task_id = t.id) < t.helpers_needed
                          and not exists (select 1 from checklist_claims c where c.task_id = t.id and c.parent_id = v_parent),
                 'mark_done', v_parent is not null and v_open and t.done_at is null and s.kind <> 'teachers'
                          and (v_team or exists (select 1 from checklist_claims c
                                                  where c.task_id = t.id and c.parent_id = v_parent)),
                 'undo_done', v_open and t.done_at is not null
                          and (v_team or (v_parent is not null and t.done_by_parent_id = v_parent)))
             ) order by t.position)
             from event_checklist_tasks t where t.section_id = s.id), '[]'::jsonb))
         order by s.position), '[]'::jsonb)
    into v_sections
    from event_checklist_sections s
   where s.event_id = p_event_id and (s.kind <> 'organisers' or v_team);

  -- Every claimable task, in parents' and organisers' sections, is done (BR167.2); shown to the organising team only.
  select count(*) > 0 and bool_and(t.done_at is not null) into v_all_done
    from event_checklist_tasks t join event_checklist_sections s on s.id = t.section_id
   where t.event_id = p_event_id and s.kind in ('parents', 'organisers');

  return platform_result('success', p_event_id, null) || jsonb_build_object('item', jsonb_build_object(
    'event_id', p_event_id, 'event_title', v_event.title, 'checklist_version', coalesce(v_head.version, 0),
    'copied_from_template_id', v_head.copied_from_template_id,
    'is_empty', not exists (select 1 from event_checklist_sections s where s.event_id = p_event_id),
    'is_open', v_open, 'is_finished', v_finished, 'is_cancelled', v_event.status = 'cancelled',
    'signup_deadline', v_event.signup_deadline, 'is_summer', v_event.is_summer,
    'sections', v_sections,
    'all_done', case when v_team then coalesce(v_all_done, false) end,
    'caller', jsonb_build_object('in_team', v_team,
                                 'can_manage', coalesce(has_core_scope(v_org, v_event.group_id), false),
                                 'can_claim_tasks', v_parent is not null and v_family is not null)));
end $$;

-- ---------------------------------------------------------------------------------------------------
-- 2a. The claim guard (BR3.1, BR3.3; FR10.1, FR10.2). Before a claim row is added, or its task changed:
--       - a claim is never moved to another task: a change of task_id is refused (request_invalid). This also keeps
--         the lock order, because a move would lock a second task after the first one's claims;
--       - an update that leaves task_id as it was (the removal anonymisation, which empties parent, family and note)
--         returns at once, so removal works even on a task that is over its limit (W5, NFR6.5);
--       - a new claim must name a parent or a typed name; an empty claim arises only from anonymisation (BR3.3);
--       - the task row is locked first, then its claims are counted, empty ones included (BR3.1). Lock order: family
--         (held by the calling function), then task, then claim rows, as the team order requires (U1, FR2.4). Every
--         current writer already holds the task row, so this lock waits for nothing on their paths (P2).
--     Volatile on purpose (no stable marker): after waiting for the task lock, the count is taken with a fresh view, so
--     it sees a claim another transaction committed while this one waited. Security definer with a fixed search path:
--     it counts every claim of the task whatever the writer may read. Reachable by no role (section 3).
-- ---------------------------------------------------------------------------------------------------
create or replace function checklist_claims_check_limit() returns trigger
language plpgsql security definer set search_path from current
as $$
declare
  v_needed integer;
  v_taken integer;
begin
  if tg_op = 'UPDATE' then
    if new.task_id is not distinct from old.task_id then
      return new;
    end if;
    perform platform_abort('validation', 'request_invalid');
  end if;
  if new.parent_id is null and new.typed_name is null then
    perform platform_abort('validation', 'request_invalid');
  end if;
  select t.helpers_needed into v_needed from event_checklist_tasks t where t.id = new.task_id for update;
  if not found then
    -- An unknown task: the foreign key refuses the row with its own error.
    return new;
  end if;
  select count(*) into v_taken from checklist_claims c where c.task_id = new.task_id;
  if v_taken + 1 > v_needed then
    perform platform_abort('conflict', 'TASK_TAKEN');
  end if;
  return new;
end $$;

create trigger checklist_claims_limit before insert or update of task_id on checklist_claims
  for each row execute function checklist_claims_check_limit();

-- ---------------------------------------------------------------------------------------------------
-- 2b. The limit guard (BR3.2; FR10.1). Before a task's helpers_needed is lowered, by any path: refuse a value below the
--     task's claims, empty ones included, with the same answer checklist_task_save gives (field_invalid on
--     helpers_needed, below_claims, with the claim count). Raising or keeping the limit is never checked. The update
--     already holds the task row, so no extra lock is taken; a claim insert waits for that row in the claim guard, so a
--     lower and a claim take turns on the task row. Volatile, so the count after a wait sees committed claims.
-- ---------------------------------------------------------------------------------------------------
create or replace function checklist_tasks_check_limit() returns trigger
language plpgsql security definer set search_path from current
as $$
declare
  v_taken integer;
begin
  if new.helpers_needed >= old.helpers_needed then
    return new;
  end if;
  select count(*) into v_taken from checklist_claims c where c.task_id = new.id;
  if new.helpers_needed < v_taken then
    perform platform_abort('validation', 'field_invalid',
      jsonb_build_object('field', 'helpers_needed', 'reason', 'below_claims', 'claims', v_taken));
  end if;
  return new;
end $$;

create trigger event_checklist_tasks_limit before update of helpers_needed on event_checklist_tasks
  for each row execute function checklist_tasks_check_limit();

-- ---------------------------------------------------------------------------------------------------
-- 3. Rights. The two guards are trigger functions: no role calls them (NFR5.6). The two read functions keep the grants
--    they already have (create or replace keeps them).
-- ---------------------------------------------------------------------------------------------------
revoke all on function
  checklist_claims_check_limit(),
  checklist_tasks_check_limit()
  from public, anon, authenticated, service_role;

commit;
