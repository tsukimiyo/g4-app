-- owner: C | Week 3 help transactions. Requires 20261212100000.
-- Lock order follows existing task mutations: project -> task -> help group.
-- SQL mirrors D's helpCandidates/helpOutcome rules under the transaction lock.
-- Only server service_role may execute these RPCs.

-- Internal helper: caller holds the project, task and group locks.
create function public.week3_coordinate_help(p_group_id uuid, p_at timestamptz)
returns public.help_request_groups language plpgsql security invoker set search_path = '' as $$
declare
  g public.help_request_groups%rowtype;
  eid uuid;
begin
  select * into strict g from public.help_request_groups where id = p_group_id for update;
  if g.status <> 'pending' then return g; end if;
  insert into public.events(project_id, task_id, type, reason, source_key, involved_member_ids, started_at)
  values (g.project_id, g.task_id, 'coordination', 'help_unanswered', 'help_unanswered:' || g.id, array[g.requester_id], p_at)
  on conflict (project_id, source_key) do nothing;
  select id into strict eid from public.events where project_id = g.project_id and source_key = 'help_unanswered:' || g.id;
  update public.help_request_groups set status = 'coordinated', event_id = eid, closed_at = p_at
    where id = g.id returning * into g;
  -- Retain invitations for aggregate outcome visibility, not who declined.
  update public.help_requests set status = 'pending', responded_at = null
    where group_id = g.id and status = 'declined';
  return g;
end;
$$;

create function public.create_week3_help(p_task_id uuid, p_member_id uuid, p_content text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  pid uuid;
  t public.tasks%rowtype;
  g public.help_request_groups%rowtype;
  at_now timestamptz;
begin
  select project_id into pid from public.tasks where id = p_task_id;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  perform 1 from public.projects where id = pid for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into t from public.tasks where id = p_task_id and project_id = pid for update;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = pid) then raise exception 'NOT_MEMBER'; end if;
  if not exists (select 1 from public.task_assignees where task_id = t.id and member_id = p_member_id) then raise exception 'NOT_ASSIGNEE'; end if;
  if not exists (select 1 from public.division_drafts where id = t.draft_id and status = 'active') then raise exception 'TASK_INACTIVE'; end if;
  if t.progress = 100 then raise exception 'TASK_COMPLETED'; end if;
  if p_content is null or char_length(btrim(p_content)) not between 1 and 500 then raise exception 'HELP_CONTENT_INVALID'; end if;
  at_now := clock_timestamp();
  select * into g from public.help_request_groups where task_id = t.id and requester_id = p_member_id and status = 'pending' for update;
  if found then
    if at_now >= g.asked_at + interval '24 hours' then
      g := public.week3_coordinate_help(g.id, g.asked_at + interval '24 hours');
    end if;
    return to_jsonb(g);
  end if;
  insert into public.help_request_groups(project_id, task_id, requester_id, content, asked_at)
    values (pid, t.id, p_member_id, btrim(p_content), at_now) returning * into g;
  insert into public.help_requests(group_id, project_id, recipient_id)
    select g.id, pid, m.id from public.members m where m.project_id = pid and m.id <> p_member_id
    and not exists (select 1 from public.task_assignees a where a.task_id = t.id and a.member_id = m.id);
  if not found then g := public.week3_coordinate_help(g.id, at_now); end if;
  return to_jsonb(g);
end;
$$;

create function public.respond_week3_help(p_request_id uuid, p_member_id uuid, p_action text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  h public.help_requests%rowtype;
  g public.help_request_groups%rowtype;
  t public.tasks%rowtype;
  at_now timestamptz;
begin
  if p_action is null or p_action not in ('accept','decline') then raise exception 'HELP_ACTION_INVALID'; end if;
  select * into h from public.help_requests where id = p_request_id and recipient_id = p_member_id;
  if not found then raise exception 'HELP_NOT_FOUND'; end if;
  perform 1 from public.projects where id = h.project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into g from public.help_request_groups where id = h.group_id;
  if not found then raise exception 'HELP_NOT_FOUND'; end if;
  select * into t from public.tasks where id = g.task_id and project_id = g.project_id for update;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  select * into g from public.help_request_groups where id = h.group_id for update;
  if not found then raise exception 'HELP_NOT_FOUND'; end if;
  select * into h from public.help_requests where id = p_request_id and recipient_id = p_member_id for update;
  if not found then raise exception 'HELP_NOT_FOUND'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = g.project_id) then raise exception 'NOT_MEMBER'; end if;
  at_now := clock_timestamp();
  if g.status = 'pending' and at_now >= g.asked_at + interval '24 hours' then
    g := public.week3_coordinate_help(g.id, g.asked_at + interval '24 hours');
  end if;
  if g.status <> 'pending' then
    return to_jsonb(g) || jsonb_build_object('my_response', case when h.status = 'accepted' then 'accepted' else null end);
  end if;
  -- Repeated identical replies are harmless; replies are final while waiting.
  if h.status <> 'pending' then
    if h.status = 'declined' and p_action = 'decline' then return to_jsonb(g) || jsonb_build_object('my_response', 'declined'); end if;
    raise exception 'HELP_ALREADY_RESPONDED';
  end if;
  if p_action = 'accept' then
    if not exists (select 1 from public.division_drafts where id = t.draft_id and status = 'active') then raise exception 'TASK_INACTIVE'; end if;
    if t.progress = 100 then raise exception 'TASK_COMPLETED'; end if;
    if not exists (select 1 from public.task_assignees where task_id = t.id and member_id = g.requester_id) then raise exception 'REQUESTER_NOT_ASSIGNEE'; end if;
    if exists (select 1 from public.task_assignees where task_id = t.id and member_id = p_member_id) then raise exception 'HELP_ALREADY_ASSIGNEE'; end if;
    insert into public.task_assignees(task_id, member_id, joined_via) values (t.id, p_member_id, 'help');
    update public.help_requests set status = 'accepted', responded_at = at_now where id = h.id;
    update public.help_request_groups set status = 'accepted', closed_at = at_now where id = g.id returning * into g;
    update public.help_requests set status = 'pending', responded_at = null where group_id = g.id and status = 'declined';
    return to_jsonb(g) || jsonb_build_object('my_response', 'accepted');
  end if;
  update public.help_requests set status = 'declined', responded_at = at_now where id = h.id;
  if not exists (select 1 from public.help_requests where group_id = g.id and status <> 'declined') then
    g := public.week3_coordinate_help(g.id, at_now);
    return to_jsonb(g) || jsonb_build_object('my_response', null);
  end if;
  return to_jsonb(g) || jsonb_build_object('my_response', 'declined');
end;
$$;

-- D's scheduled job calls this for pending groups; safe if repeated or raced with acceptance.
-- Uses real clock, so the time machine must shift asked_at (D owns that integration).
create function public.expire_week3_help(p_group_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  g public.help_request_groups%rowtype;
  at_now timestamptz;
begin
  select * into g from public.help_request_groups where id = p_group_id;
  if not found then raise exception 'HELP_NOT_FOUND'; end if;
  perform 1 from public.projects where id = g.project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  perform 1 from public.tasks where id = g.task_id and project_id = g.project_id for update;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  select * into g from public.help_request_groups where id = p_group_id for update;
  if not found then raise exception 'HELP_NOT_FOUND'; end if;
  at_now := clock_timestamp();
  if g.status = 'pending' and at_now >= g.asked_at + interval '24 hours' then
    g := public.week3_coordinate_help(g.id, g.asked_at + interval '24 hours');
  end if;
  return to_jsonb(g);
end;
$$;

revoke all on function public.week3_coordinate_help(uuid,timestamptz), public.create_week3_help(uuid,uuid,text), public.respond_week3_help(uuid,uuid,text), public.expire_week3_help(uuid) from public, anon, authenticated;
grant execute on function public.week3_coordinate_help(uuid,timestamptz), public.create_week3_help(uuid,uuid,text), public.respond_week3_help(uuid,uuid,text), public.expire_week3_help(uuid) to service_role;
