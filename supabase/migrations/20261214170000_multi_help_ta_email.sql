-- Allow every invited member to respond within the original 24-hour window.
-- accepted means at least one helper; closed_at records first acceptance.
drop index if exists public.help_requests_one_accept_idx;

create or replace function public.respond_week3_help(p_request_id uuid, p_member_id uuid, p_action text)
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
  if g.status = 'coordinated' then
    return to_jsonb(g) || jsonb_build_object('my_response', null);
  end if;
  if h.status = 'accepted' and p_action = 'accept' then
    return to_jsonb(g) || jsonb_build_object('my_response', 'accepted');
  end if;
  if at_now >= g.asked_at + interval '24 hours' then
    return to_jsonb(g) || jsonb_build_object('my_response', h.status);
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
    update public.help_request_groups set status = 'accepted', closed_at = coalesce(closed_at, at_now) where id = g.id returning * into g;
    return to_jsonb(g) || jsonb_build_object('my_response', 'accepted');
  end if;
  update public.help_requests set status = 'declined', responded_at = at_now where id = h.id;
  if g.status = 'pending' and not exists (select 1 from public.help_requests where group_id = g.id and status <> 'declined') then
    g := public.week3_coordinate_help(g.id, at_now);
    return to_jsonb(g) || jsonb_build_object('my_response', null);
  end if;
  return to_jsonb(g) || jsonb_build_object('my_response', 'declined');
end;
$$;

-- Persist provider success and in-app notification in the same transaction.
create or replace function public.finish_week3_ta_email(p_event_id uuid,p_lease_token uuid,p_success boolean,p_provider_id text,p_error text)
returns boolean language plpgsql set search_path = '' as $$
declare e public.events%rowtype; j public.week3_ta_email_jobs%rowtype; v_now timestamptz; t_title text;
begin
  select * into e from public.events where id=p_event_id;
  if not found then return false; end if;
  perform 1 from public.projects where id=e.project_id for update;
  select * into e from public.events where id=p_event_id for update;
  if not found then return false; end if;
  select * into j from public.week3_ta_email_jobs where event_id=e.id for update;
  if not found or j.state<>'sending' or j.lease_token is distinct from p_lease_token then return false; end if;
  v_now:=clock_timestamp();
  if p_success then
    if nullif(btrim(p_provider_id),'') is null then raise exception 'EMAIL_PROVIDER_ID_REQUIRED'; end if;
    if e.resolved_at is not null or e.emailed_at is not null then raise exception 'EVENT_NOT_OPEN'; end if;
    if j.simulated then raise exception 'SIMULATED_EMAIL_NOT_ALLOWED'; end if;
    update public.events set emailed_at=v_now where id=e.id;
    update public.week3_ta_email_jobs set state='sent',provider_id=p_provider_id,last_error=null,lease_token=null,lease_until=null where event_id=e.id;
    select title into t_title from public.tasks where id=e.task_id;
    insert into public.notifications(project_id,member_id,kind,title,body,link,dedupe_key)
      select e.project_id,m.id,'event_emailed',left('「'||coalesce(t_title,'任務')||'」已寄信通知助教',100),
        '紅色事件已逾期，已寄信通知助教。', '/p/'||e.project_id||'/events/'||e.id, 'event_emailed:'||e.id
      from public.members m where m.project_id=e.project_id
      on conflict(member_id,dedupe_key) do nothing;
  else
    update public.week3_ta_email_jobs set state='pending',last_error=left(coalesce(p_error,'SEND_FAILED'),200),
      next_attempt_at=v_now+interval '5 minutes',lease_token=null,lease_until=null where event_id=e.id;
  end if;
  return true;
end; $$;

-- Repair missing notifications for genuine prior successful sends only.
insert into public.notifications(project_id,member_id,kind,title,body,link,dedupe_key)
select e.project_id,m.id,'event_emailed',left('「'||coalesce(t.title,'任務')||'」已寄信通知助教',100),
  '紅色事件已逾期，已寄信通知助教。', '/p/'||e.project_id||'/events/'||e.id, 'event_emailed:'||e.id
from public.events e join public.week3_ta_email_jobs j on j.event_id=e.id
join public.members m on m.project_id=e.project_id left join public.tasks t on t.id=e.task_id
where e.emailed_at is not null and j.state='sent' and not j.simulated and nullif(j.provider_id,'') is not null
on conflict(member_id,dedupe_key) do nothing;

-- Keep write RPCs inaccessible to browser clients.
revoke all on function public.respond_week3_help(uuid,uuid,text), public.finish_week3_ta_email(uuid,uuid,boolean,text,text) from public, anon, authenticated;
grant execute on function public.respond_week3_help(uuid,uuid,text), public.finish_week3_ta_email(uuid,uuid,boolean,text,text) to service_role;
