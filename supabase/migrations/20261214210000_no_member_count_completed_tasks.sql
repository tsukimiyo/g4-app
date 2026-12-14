-- owner: C（E 代寫，組上同意）| 不設定專題人數；Milestone 結束之前，完工的任務沒有例外
-- 1. 專題人數不再是「要湊滿」的數字：member_count 只剩加入上限，一律 10（組員顏色只有 10 種）。
--    送出／確認／生效分工不再檢查全員到齊（舊流程；里程碑流程本來就沒有這個檢查）。
-- 2. 完工的任務在 Milestone 結束之前也可以求助、接受幫忙；結束之後維持原本的 TASK_COMPLETED。
-- 函式內容照目前的版本，只改上面說的那幾行；權限沿用（create or replace 不會改動 grant）。

alter table public.projects alter column member_count set default 10;
update public.projects set member_count = 10 where member_count <> 10;

CREATE OR REPLACE FUNCTION public.submit_division_draft(p_draft_id uuid, p_member_id uuid, p_expected_updated_at timestamp with time zone, p_expected_members uuid[], p_expected_final_deadline date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_pid uuid;
  v_project public.projects%rowtype;
  v_draft public.division_drafts%rowtype;
  v_members uuid[];
begin
  select project_id into v_pid from public.division_drafts where id = p_draft_id;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  select * into v_project from public.projects where id = v_pid for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into v_draft from public.division_drafts where id = p_draft_id for update;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  if v_draft.milestone_id is not null or exists (select 1 from public.milestones where project_id = v_draft.project_id) then raise exception 'MILESTONE_REQUIRED'; end if;
  select coalesce(array_agg(id order by id), '{}'::uuid[]) into v_members from public.members where project_id = v_pid;
  if not (p_member_id = any(v_members)) then raise exception 'NOT_MEMBER'; end if;
  if v_draft.status <> 'draft' then raise exception 'DRAFT_LOCKED'; end if;
  -- Reject an old version while holding the same project lock as activation.
  if exists (select 1 from public.division_drafts
    where project_id = v_pid and status = 'active' and version > v_draft.version) then
    raise exception 'DRAFT_OUTDATED';
  end if;
  if v_draft.updated_at is distinct from p_expected_updated_at
    or v_members is distinct from (select array_agg(m order by m) from unnest(p_expected_members) as u(m))
    or v_project.final_deadline is distinct from p_expected_final_deadline then
    raise exception 'DRAFT_CHANGED';
  end if;
  delete from public.division_confirmations where draft_id = p_draft_id;
  insert into public.division_confirmations(draft_id, member_id, result)
  values (p_draft_id, p_member_id, 'confirmed');
  update public.division_drafts set status = 'pending',
    updated_at = greatest(clock_timestamp(), v_draft.updated_at + interval '1 microsecond')
    where id = p_draft_id;
  return jsonb_build_object('status', 'pending', 'confirmed', 1, 'total', cardinality(v_members));
end;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_division_draft(p_draft_id uuid, p_member_id uuid, p_expected_updated_at timestamp with time zone, p_result text, p_comment text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_pid uuid;
  v_project public.projects%rowtype;
  v_draft public.division_drafts%rowtype;
  v_total integer;
  v_confirmed integer;
  v_status text := 'pending';
begin
  select project_id into v_pid from public.division_drafts where id = p_draft_id;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  select * into v_project from public.projects where id = v_pid for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into v_draft from public.division_drafts where id = p_draft_id for update;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  if v_draft.milestone_id is not null or exists (select 1 from public.milestones where project_id = v_draft.project_id) then raise exception 'MILESTONE_REQUIRED'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = v_pid) then raise exception 'NOT_MEMBER'; end if;
  if v_draft.status <> 'pending' then raise exception 'DRAFT_LOCKED'; end if;
  if v_draft.updated_at is distinct from p_expected_updated_at then raise exception 'DRAFT_CHANGED'; end if;
  select count(*) into v_total from public.members where project_id = v_pid;
  -- W1: submit requires full capacity; no membership removal API. The membership set is stable.
  if p_result = 'change_requested' then
    if p_comment is null or char_length(btrim(p_comment)) = 0 or char_length(p_comment) > 200 then raise exception 'DRAFT_INVALID'; end if;
    delete from public.division_confirmations where draft_id = p_draft_id and result = 'confirmed';
    insert into public.division_confirmations(draft_id,member_id,result,comment)
      values(p_draft_id,p_member_id,'change_requested',p_comment)
      on conflict(draft_id,member_id) do update set result = excluded.result,comment = excluded.comment,created_at = clock_timestamp();
    update public.division_drafts set status = 'draft', updated_at = greatest(clock_timestamp(),updated_at + interval '1 microsecond') where id = p_draft_id;
    return jsonb_build_object('status','draft','confirmed',0,'total',v_total);
  elsif p_result is distinct from 'confirmed' then raise exception 'DRAFT_INVALID'; end if;
  if exists (select 1 from public.division_drafts where project_id = v_pid and status = 'active' and version > v_draft.version) then raise exception 'DRAFT_OUTDATED'; end if;
  insert into public.division_confirmations as c(draft_id,member_id,result,comment)
    values(p_draft_id,p_member_id,'confirmed',null)
    on conflict(draft_id,member_id) do update set result = excluded.result,comment = null
    where c.result <> 'confirmed';
  select count(*) into v_confirmed from public.division_confirmations c join public.members m on m.id = c.member_id
    where c.draft_id = p_draft_id and c.result = 'confirmed' and m.project_id = v_pid;
  if v_confirmed = v_total then
    perform public.activate_draft(p_draft_id);
    v_status := 'active';
  end if;
  -- Ordinary votes do not modify updated_at: parallel votes for the same round are valid.
  return jsonb_build_object('status',v_status,'confirmed',v_confirmed,'total',v_total);
end;
$function$;

CREATE OR REPLACE FUNCTION public.activate_draft(p_draft_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_pid uuid;
  v_project public.projects%rowtype;
  v_draft public.division_drafts%rowtype;
  v_task jsonb;
  v_assignee jsonb;
  v_tid uuid;
  v_seen uuid[] := '{}'::uuid[];
  v_evidence integer[];
  v_all_evidence integer[] := '{}'::integer[];
  v_tasks jsonb := '[]'::jsonb;
  v_days integer;
  v_time time;
begin
  select project_id into v_pid from public.division_drafts where id = p_draft_id;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  select * into v_project from public.projects where id = v_pid for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into v_draft from public.division_drafts where id = p_draft_id for update;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  if v_draft.milestone_id is not null or exists (select 1 from public.milestones where project_id = v_draft.project_id) then raise exception 'MILESTONE_REQUIRED'; end if;
  if v_draft.status <> 'pending' then raise exception 'DRAFT_LOCKED'; end if;
  if exists (select 1 from public.division_drafts where project_id = v_pid and milestone_id is null and status = 'active' and version > v_draft.version) then
    raise exception 'DRAFT_OUTDATED';
  end if;
  -- Direct service-role calls must also obey the all-member confirmation rule.
  if exists (select 1 from public.members m where m.project_id = v_pid and not exists (
    select 1 from public.division_confirmations c where c.draft_id = p_draft_id and c.member_id = m.id and c.result = 'confirmed'
  )) then raise exception 'DRAFT_NOT_CONFIRMED'; end if;
  if v_draft.import_id is not null and not exists (select 1 from public.transcript_imports where id = v_draft.import_id and project_id = v_pid) then
    raise exception 'DRAFT_INVALID';
  end if;
  if jsonb_typeof(v_draft.tasks) <> 'array' or jsonb_array_length(v_draft.tasks) = 0 then raise exception 'DRAFT_INVALID'; end if;
  -- Recheck structural integrity, in particular references that may have changed after submit.
  if exists (select 1 from public.members m where m.project_id = v_pid and not exists (
    select 1 from jsonb_array_elements(v_draft.tasks) as t(value) cross join lateral jsonb_array_elements(t.value->'assignees') as a(value) where (a.value->>'memberId')::uuid = m.id
  )) then raise exception 'DRAFT_INVALID'; end if;
  for v_task in select value from jsonb_array_elements(v_draft.tasks) loop
    if nullif(btrim(v_task->>'title'), '') is null or v_task->>'deadline' is null
      or (v_task->>'deadline')::date > v_project.final_deadline
      or coalesce(jsonb_array_length(v_task->'assignees'), 0) = 0 then raise exception 'DRAFT_INVALID'; end if;
    -- Do not invalidate an already submitted agreement solely because midnight passed.
    v_evidence := array(select distinct value::integer from jsonb_array_elements_text(v_task->'evidence') order by value::integer);
    if cardinality(v_evidence) > 0 and (v_draft.import_id is null or exists (
      select 1 from unnest(v_evidence) e(idx) where not exists (
        select 1 from public.transcript_messages m where m.import_id = v_draft.import_id and m.idx = e.idx
      )
    )) then raise exception 'DRAFT_INVALID'; end if;
    v_all_evidence := v_all_evidence || v_evidence;
    v_tid := (v_task->>'taskId')::uuid;
    v_days := (v_task->>'reportEveryDays')::integer;
    v_time := coalesce((v_task->>'reportTime')::time, '21:00'::time);
    if v_tid is null then
      -- DB default is 7 until the frequency screen saves its suggestion/selection.
      insert into public.tasks(project_id,draft_id,title,deadline,report_every_days,report_time,evidence)
      values(v_pid,p_draft_id,v_task->>'title',(v_task->>'deadline')::date,v_days,v_time,v_evidence)
      returning id, report_every_days, report_time into v_tid,v_days,v_time;
    else
      if v_tid = any(v_seen) then raise exception 'DRAFT_INVALID'; end if;
      -- Preserve progress, created_at and UUID. Null frequency means no new setting.
      update public.tasks set draft_id = p_draft_id, title = v_task->>'title', deadline = (v_task->>'deadline')::date,
        report_every_days = coalesce(v_days,report_every_days), report_time = case when v_days is null then report_time else v_time end,
        evidence = v_evidence where id = v_tid and project_id = v_pid
        returning report_every_days, report_time into v_days,v_time;
      if not found then raise exception 'DRAFT_INVALID'; end if;
    end if;
    v_seen := array_append(v_seen,v_tid);
    for v_assignee in select value from jsonb_array_elements(v_task->'assignees') loop
      if not exists (select 1 from public.members where id = (v_assignee->>'memberId')::uuid and project_id = v_pid) then
        raise exception 'DRAFT_INVALID';
      end if;
      insert into public.task_assignees(task_id, member_id, part, joined_via)
      values(v_tid,(v_assignee->>'memberId')::uuid,v_assignee->>'part','initial')
      on conflict(task_id,member_id) do update set part = excluded.part;
    end loop;
    delete from public.task_assignees a where a.task_id = v_tid and not exists (
      select 1 from jsonb_array_elements(v_task->'assignees') as j(value) where (j.value->>'memberId')::uuid = a.member_id
    );
    -- Keep the activated JSON snapshot consistent with materialized tasks.
    v_tasks := v_tasks || jsonb_build_array(v_task || jsonb_build_object('taskId',v_tid,'reportEveryDays',v_days,'reportTime',left(v_time::text,5)));
  end loop;
  -- Do not delete omitted task rows: future checkins may reference them. Active UI filters by active draft_id.
  update public.division_drafts set status = 'superseded', updated_at = greatest(clock_timestamp(),updated_at + interval '1 microsecond')
    where project_id = v_pid and milestone_id is null and status = 'active' and id <> p_draft_id;
  update public.division_drafts set status = 'active', tasks = v_tasks,
    updated_at = greatest(clock_timestamp(),updated_at + interval '1 microsecond') where id = p_draft_id;
  if v_draft.import_id is not null then
    delete from public.transcript_messages where import_id = v_draft.import_id and not (idx = any(v_all_evidence));
  end if;
end;
$function$;

-- 完工而且 Milestone 已經結束（台北日期晚於結束日）＝鎖定。時光機會把 end_date 往前推，直接用真實時間比。
create function public.week3_task_locked(p_milestone_id uuid, p_progress integer)
returns boolean language sql stable set search_path = '' as $$
  select p_progress = 100 and coalesce((
    select m.end_date < (clock_timestamp() at time zone 'Asia/Taipei')::date
    from public.milestones m where m.id = p_milestone_id
  ), true);
$$;
revoke all on function public.week3_task_locked(uuid, integer) from public, anon, authenticated;
grant execute on function public.week3_task_locked(uuid, integer) to service_role;

CREATE OR REPLACE FUNCTION public.create_week3_help(p_task_id uuid, p_member_id uuid, p_content text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  if public.week3_task_locked(t.milestone_id, t.progress) then raise exception 'TASK_COMPLETED'; end if;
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
$function$;

CREATE OR REPLACE FUNCTION public.respond_week3_help(p_request_id uuid, p_member_id uuid, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    if public.week3_task_locked(t.milestone_id, t.progress) then raise exception 'TASK_COMPLETED'; end if;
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
$function$;
