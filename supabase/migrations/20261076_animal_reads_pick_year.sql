-- U8 repair (Step 24, NFR9.5): the three animal-care reads choose the school year themselves, so each screen asks the
-- database once for its content. A missing school year id (null) now means the year the screens already use,
-- rota_pick_school_year: the one containing today, else the next one, else the latest. With no such year an allowed
-- caller gets a success that says there is no year (`school_year_id` is null). A given id behaves as before: a year
-- that is not the caller's community's is denied. Every answer now names the year it is about; the settings read also
-- names it for the page heading.
--
-- Who may call each read does not change: the caller checks come first, in the same order as before, and the year is
-- picked only from the caller's own community. Rights: `create or replace` with the same signature keeps each
-- function's owner and grants; they are restated at the end (revoke all, then execute for `authenticated` only), as
-- 20261068 left them. The bodies are those of 20261068, which no later file replaced. Forward-only: earlier files are
-- not edited.
begin;

-- animal_calendar_get (BR80.1): the year's times and alert group, or the defaults before a calendar exists. Super
-- admin only; everyone else is denied.
create or replace function animal_calendar_get(p_school_year_id uuid) returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
  v_year school_years%rowtype;
  v_cal animal_calendars%rowtype;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  v_org := identity_actor_organization();
  if not coalesce(has_super_scope(v_org), false) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  select * into v_year from school_years y
   where y.organization_id = v_org and y.id = coalesce(p_school_year_id, rota_pick_school_year(v_org));
  if not found then
    if p_school_year_id is not null then
      return platform_result('denied', null, 'authorization_denied');
    end if;
    return platform_result('success', null, null)
      || jsonb_build_object('school_year_id', null, 'school_year_name', null);
  end if;
  select * into v_cal from animal_calendars c where c.school_year_id = v_year.id;
  return platform_result('success', null, null) || jsonb_build_object(
    'school_year_id', v_year.id,
    'school_year_name', v_year.name,
    'exists', v_cal.id is not null,
    'morning_start', to_char(coalesce(v_cal.morning_start, '07:30'::time), 'HH24:MI'),
    'afternoon_start', to_char(coalesce(v_cal.afternoon_start, '16:00'::time), 'HH24:MI'),
    'care_group_id', case when v_cal.id is null then animal_care_group_of_year(v_year.id) else v_cal.care_group_id end,
    'generated_at', v_cal.generated_at,
    'slot_count', coalesce((select count(*) from animal_slots s where s.calendar_id = v_cal.id), 0),
    'version', coalesce(v_cal.version, 0),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) order by g.name, g.id)
                          from groups g where g.school_year_id = v_year.id and g.status = 'active'), '[]'::jsonb));
end $$;

-- animal_slots_list (BR81.6, BR82.3). Every signed-in member of the community reads the slots from a date, a number
-- of weeks at a time. A row carries the holder's family display name only, never a contact detail; the caller's own
-- family sees whether it may hold the day and whether giving up is still allowed. The duty links for the two parts
-- come from info_links_for_duty.
create or replace function animal_slots_list(p_school_year_id uuid, p_from_date date, p_weeks integer)
returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
  v_year uuid;
  v_family uuid;
  v_from date := coalesce(p_from_date, school_today());
  v_weeks integer := coalesce(p_weeks, 2);
  v_to date;
  v_rows jsonb;
  v_morning uuid;
  v_afternoon uuid;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if not coalesce(can_read_community(), false) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  v_org := identity_actor_organization();
  if v_weeks not between 1 and 8 then
    return platform_result('validation', null, 'request_invalid');
  end if;
  v_year := coalesce(p_school_year_id, rota_pick_school_year(v_org));
  v_to := v_from + v_weeks * 7 - 1;
  if v_year is null then
    return platform_result('success', null, null) || jsonb_build_object(
      'school_year_id', null, 'from_date', v_from, 'to_date', v_to, 'slots', '[]'::jsonb,
      'info_links_morning', '[]'::jsonb, 'info_links_afternoon', '[]'::jsonb);
  end if;
  if not exists (select 1 from school_years y where y.id = v_year and y.organization_id = v_org) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  v_family := directory_actor_family();

  select coalesce(jsonb_agg(jsonb_build_object(
           'slot_date', s.slot_date,
           'part', s.part,
           'start_time', to_char(t.starts_at at time zone 'Europe/Budapest', 'HH24:MI'),
           'duty_id', t.id,
           'duty_version', t.version,
           'place_id', pl.id,
           'place_version', pl.version,
           'family_name', case when pl.id is null then null else family_display_name(pl.family_id) end,
           'mine', pl.id is not null and v_family is not null and pl.family_id = v_family,
           'in_swap', pl.id is not null and (pl.status in ('swap_pending', 'cancellation_pending') or exists (
                        select 1 from change_requests r
                         where r.status = 'open' and (r.assignment_id = pl.id or r.target_assignment_id = pl.id))),
           'started', t.starts_at <= now(),
           'cancelled', t.status = 'cancelled',
           'can_give_up', pl.id is not null and v_family is not null and pl.family_id = v_family
                          and t.status = 'open' and t.starts_at - now() > interval '24 hours'
                          and pl.status = 'active' and not exists (
                            select 1 from change_requests r
                             where r.status = 'open' and (r.assignment_id = pl.id or r.target_assignment_id = pl.id)),
           'may_hold', case when v_family is null then false
                            else coalesce((family_may_hold_duty(v_family, s.slot_date)->>'allowed')::boolean, false) end,
           'hold_reason', case when v_family is null then 'no_family'
                               else family_may_hold_duty(v_family, s.slot_date)->>'reason' end
         ) order by s.slot_date, s.part desc), '[]'::jsonb)
    into v_rows
    from animal_calendars c
    join animal_slots s on s.calendar_id = c.id
    join tasks t on t.id = s.duty_id
    left join lateral (select a.* from assignments a where a.task_id = t.id and a.status <> 'removed'
                        order by a.created_at, a.id limit 1) pl on true
   where c.school_year_id = v_year and c.organization_id = v_org
     and s.slot_date between v_from and v_to;

  select (select s.duty_id from animal_slots s join animal_calendars c on c.id = s.calendar_id
           where c.school_year_id = v_year and s.part = 'morning' and s.slot_date >= v_from
           order by s.slot_date limit 1),
         (select s.duty_id from animal_slots s join animal_calendars c on c.id = s.calendar_id
           where c.school_year_id = v_year and s.part = 'afternoon' and s.slot_date >= v_from
           order by s.slot_date limit 1)
    into v_morning, v_afternoon;

  return platform_result('success', null, null) || jsonb_build_object(
    'school_year_id', v_year,
    'from_date', v_from,
    'to_date', v_to,
    'slots', v_rows,
    'info_links_morning', case when v_morning is null then '[]'::jsonb else info_links_for_duty(v_morning, v_from) end,
    'info_links_afternoon', case when v_afternoon is null then '[]'::jsonb else info_links_for_duty(v_afternoon, v_from) end);
end $$;

-- animal_fair_share (BR83): the caller's family first, then every counted family, worked out by
-- animal_fair_share_figures.
create or replace function animal_fair_share(p_school_year_id uuid) returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
  v_year uuid;
  v_family uuid;
  v_rows jsonb;
  v_mine jsonb;
  v_average numeric;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if not coalesce(can_read_community(), false) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  v_org := identity_actor_organization();
  v_year := coalesce(p_school_year_id, rota_pick_school_year(v_org));
  if v_year is null then
    return platform_result('success', null, null) || jsonb_build_object(
      'school_year_id', null, 'average', 0, 'mine', null, 'families', '[]'::jsonb);
  end if;
  if not exists (select 1 from school_years y where y.id = v_year and y.organization_id = v_org) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  v_family := directory_actor_family();
  select coalesce(jsonb_agg(jsonb_build_object(
           'family_name', family_display_name(r.family_id),
           'count', r.held,
           'share', round(r.share, 1),
           'active_weeks', r.active_weeks,
           'mine', v_family is not null and r.family_id = v_family)
         order by (v_family is not null and r.family_id = v_family) desc, family_display_name(r.family_id), r.family_id),
         '[]'::jsonb),
         max(r.average)
    into v_rows, v_average
    from animal_fair_share_figures(v_year) r;
  select x into v_mine from jsonb_array_elements(v_rows) x where (x->>'mine')::boolean limit 1;
  return platform_result('success', null, null) || jsonb_build_object(
    'school_year_id', v_year,
    'average', round(coalesce(v_average, 0), 1),
    'mine', v_mine,
    'families', v_rows);
end $$;

-- The rights as 20261068 left them (kept by `create or replace`, restated here).
revoke all on function
  animal_calendar_get(uuid),
  animal_slots_list(uuid, date, integer),
  animal_fair_share(uuid)
  from public, anon, authenticated, service_role;

grant execute on function
  animal_calendar_get(uuid),
  animal_slots_list(uuid, date, integer),
  animal_fair_share(uuid)
  to authenticated;

commit;
