-- U11, BR161.2 and contract C14: the group's template list answers the fields the screens need. As first written,
-- template_list returned only id, title and status, so the app refused the answer and the group templates page showed
-- an error. Each item now also carries name, working_group_id, group_name, task_count and version, as
-- template_list_admin does. id, title and status stay for C14. Who may call it, the refusals, the order, the pinned
-- search path and the grants are unchanged.

begin;

create or replace function template_list(p_group_id uuid) returns jsonb
language plpgsql stable security definer set search_path from current
as $$
declare
  v_org uuid;
  v_items jsonb;
begin
  if not current_session_is_active() then
    return platform_result('denied', null, 'session_inactive');
  end if;
  if p_group_id is null or not can_manage_group(p_group_id) then
    return platform_result('denied', null, 'authorization_denied');
  end if;
  v_org := identity_actor_organization();
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.name, 'status', case when t.is_removed then 'removed' else 'active' end,
           'name', t.name, 'working_group_id', t.working_group_id, 'group_name', g.name,
           'task_count', (select count(*) from checklist_template_tasks k where k.template_id = t.id),
           'version', t.version)
         order by t.is_removed, lower(t.name), t.id), '[]'::jsonb)
    into v_items
    from checklist_templates t
    left join groups g on g.id = t.working_group_id
    where t.organization_id = v_org and t.working_group_id = p_group_id;
  return platform_result('success', p_group_id, null) || jsonb_build_object('items', v_items);
end $$;

-- The rights as 20261067 left them (kept by `create or replace`, restated here).
revoke all on function template_list(uuid) from public, anon, authenticated, service_role;

grant execute on function template_list(uuid) to authenticated;

commit;
