-- owner C | Week 2 #29-32. Apply after milestone lease migration.
-- New RPCs take project -> milestone -> draft -> task locks; project lock also
-- serializes version allocation and the existing set_task_frequency RPC.
-- Legacy RPCs remain usable only for projects without milestones until cutover.
create or replace function public.create_manual_draft(p_project_id uuid, p_member_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_draft public.division_drafts%rowtype;
  v_version integer;
begin
  perform 1 from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  if exists (select 1 from public.milestones where project_id = p_project_id) then raise exception 'MILESTONE_REQUIRED'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.division_drafts where project_id = p_project_id;
  insert into public.division_drafts(project_id, version, source, status, created_by)
  values (p_project_id, v_version, 'manual', 'draft', p_member_id)
  returning * into v_draft;
  return to_jsonb(v_draft);
end;
$$;

create or replace function public.update_division_draft(
  p_draft_id uuid, p_member_id uuid, p_expected_updated_at timestamptz,
  p_tasks jsonb, p_open_questions jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_draft public.division_drafts%rowtype;
begin
  select * into v_draft from public.division_drafts where id = p_draft_id for update;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  if v_draft.milestone_id is not null or exists (select 1 from public.milestones where project_id = v_draft.project_id) then raise exception 'MILESTONE_REQUIRED'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = v_draft.project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  if v_draft.status <> 'draft' then raise exception 'DRAFT_LOCKED'; end if;
  if v_draft.updated_at is distinct from p_expected_updated_at then raise exception 'DRAFT_CHANGED'; end if;
  update public.division_drafts
  set tasks = p_tasks, open_questions = p_open_questions,
      updated_at = greatest(clock_timestamp(), v_draft.updated_at + interval '1 microsecond')
  where id = p_draft_id returning * into v_draft;
  return to_jsonb(v_draft);
end;
$$;

create or replace function public.submit_division_draft(
  p_draft_id uuid, p_member_id uuid, p_expected_updated_at timestamptz,
  p_expected_members uuid[], p_expected_final_deadline date
) returns jsonb language plpgsql security invoker set search_path = '' as $$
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
  if cardinality(v_members) < v_project.member_count then raise exception 'MEMBERS_NOT_JOINED'; end if;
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
$$;

create or replace function public.confirm_division_draft(
  p_draft_id uuid,p_member_id uuid,p_expected_updated_at timestamptz,p_result text,p_comment text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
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
  if v_total <> v_project.member_count then raise exception 'MEMBERS_NOT_JOINED'; end if;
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
$$;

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
  if (select count(*) from public.members where project_id = v_pid) <> v_project.member_count then
    raise exception 'MEMBERS_NOT_JOINED';
  end if;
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

-- Open/resume a single editable draft; new tasks and adjust both start from
-- the current active task set. Read live tasks, not stale frequency snapshots.
create function public.open_week2_draft(p_project_id uuid,p_milestone_id uuid,
  p_member_id uuid,p_lock_token uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_draft public.division_drafts%rowtype;
  v_active public.division_drafts%rowtype;
  v_version integer;
  v_tasks jsonb := '[]'::jsonb;
  v_has_active boolean;
begin
  perform 1 from public.projects where id=p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  perform public.assert_week2_milestone_lock(p_project_id,p_milestone_id,p_member_id,p_lock_token);
  select * into v_draft from public.division_drafts where milestone_id=p_milestone_id and status in ('draft','pending') for update;
  if found then
    if v_draft.status <> 'draft' then raise exception 'DRAFT_LOCKED'; end if;
    return to_jsonb(v_draft);
  end if;
  select * into v_active from public.division_drafts where milestone_id=p_milestone_id and status='active';
  v_has_active := found;
  if v_has_active then
    select coalesce(jsonb_agg(jsonb_build_object(
      'key',coalesce(j.value->>'key',t.id::text),'taskId',t.id,'title',t.title,
      'deadline',t.deadline,'deadlineText',j.value->'deadlineText',
      'evidence',to_jsonb(t.evidence),'confidence',j.value->'confidence',
      'reportEveryDays',t.report_every_days,'reportTime',left(t.report_time::text,5),
      'assignees',coalesce((select jsonb_agg(jsonb_build_object('memberId',a.member_id,'part',a.part) order by a.member_id)
        from public.task_assignees a where a.task_id=t.id),'[]'::jsonb)
      ) order by t.created_at,t.id),'[]'::jsonb) into v_tasks
    from public.tasks t
    left join lateral (select value from jsonb_array_elements(v_active.tasks) where value->>'taskId'=t.id::text limit 1) j on true
    where t.draft_id=v_active.id and t.milestone_id=p_milestone_id;
  end if;
  select coalesce(max(version),0)+1 into v_version from public.division_drafts where project_id=p_project_id;
  insert into public.division_drafts(project_id,milestone_id,version,source,import_id,status,tasks,open_questions,created_by)
  values(p_project_id,p_milestone_id,v_version,coalesce(v_active.source,'manual'),v_active.import_id,'draft',v_tasks,
    coalesce(v_active.open_questions,'[]'::jsonb),p_member_id) returning * into v_draft;
  return to_jsonb(v_draft);
end;
$$;

-- All new writes must use this guard within the same transaction.
create function public.lock_week2_draft(p_draft_id uuid,p_member_id uuid,p_lock_token uuid,p_expected_updated_at timestamptz)
returns public.division_drafts language plpgsql security invoker set search_path = '' as $$
declare v_draft public.division_drafts%rowtype;
begin
  select * into v_draft from public.division_drafts where id=p_draft_id;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  if v_draft.milestone_id is null then raise exception 'MILESTONE_REQUIRED'; end if;
  perform 1 from public.projects where id=v_draft.project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  perform public.assert_week2_milestone_lock(v_draft.project_id,v_draft.milestone_id,p_member_id,p_lock_token);
  select * into v_draft from public.division_drafts where id=p_draft_id for update;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  if v_draft.status <> 'draft' then raise exception 'DRAFT_LOCKED'; end if;
  if v_draft.updated_at is distinct from p_expected_updated_at then raise exception 'DRAFT_CHANGED'; end if;
  return v_draft;
end;
$$;

create function public.update_week2_draft(p_draft_id uuid,p_member_id uuid,p_lock_token uuid,
  p_expected_updated_at timestamptz,p_tasks jsonb,p_open_questions jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_draft public.division_drafts%rowtype;
begin
  v_draft := public.lock_week2_draft(p_draft_id,p_member_id,p_lock_token,p_expected_updated_at);
  update public.division_drafts set tasks=p_tasks,open_questions=p_open_questions,
    updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond')
    where id=p_draft_id returning * into v_draft;
  return to_jsonb(v_draft);
end;
$$;

-- Direct activation. The old one-argument activate_draft is legacy-only.
create function public.activate_week2_draft(p_draft_id uuid,p_member_id uuid,p_lock_token uuid,
  p_expected_updated_at timestamptz,p_expected_milestone_updated_at timestamptz,p_expected_members uuid[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_draft public.division_drafts%rowtype;
  v_mid uuid;
  v_pid uuid;
  v_ms public.milestones%rowtype;
  v_active uuid;
  v_task jsonb;
  v_assignee jsonb;
  v_tid uuid;
  v_seen uuid[] := '{}'::uuid[];
  v_evidence integer[];
  v_tasks jsonb := '[]'::jsonb;
  v_days integer;
  v_time time;
  v_members uuid[];
begin
  v_draft := public.lock_week2_draft(p_draft_id,p_member_id,p_lock_token,p_expected_updated_at);
  v_mid := v_draft.milestone_id; v_pid := v_draft.project_id;
  select * into v_ms from public.milestones where id=v_mid;
  select coalesce(array_agg(id order by id),'{}'::uuid[]) into v_members from public.members where project_id=v_pid;
  if v_ms.updated_at is distinct from p_expected_milestone_updated_at or
     v_members is distinct from (select array_agg(m order by m) from unnest(p_expected_members) u(m)) then
    raise exception 'DRAFT_CHANGED';
  end if;
  select id into v_active from public.division_drafts where milestone_id=v_mid and status='active';
  if exists (select 1 from public.division_drafts where id=v_active and version>v_draft.version) then raise exception 'DRAFT_OUTDATED'; end if;
  if v_draft.import_id is not null and not exists(select 1 from public.transcript_imports where id=v_draft.import_id and milestone_id=v_mid and project_id=v_pid) then raise exception 'DRAFT_INVALID'; end if;
  if jsonb_typeof(v_draft.tasks) is distinct from 'array' or jsonb_array_length(v_draft.tasks)=0 then raise exception 'DRAFT_INVALID'; end if;
  -- Keep current D warning policy: no missing assignees/deadlines, every joined member assigned,
  -- no duplicate trimmed titles, no past dates. D may revise the shared policy later.
  if exists (select 1 from public.members m where m.project_id=v_pid and not exists (
      select 1 from jsonb_array_elements(v_draft.tasks) t(value) cross join lateral jsonb_array_elements(t.value->'assignees') a(value)
      where (a.value->>'memberId')::uuid=m.id)) then raise exception 'DRAFT_INVALID'; end if;
  if exists (select 1 from jsonb_array_elements(v_draft.tasks) t(value) group by btrim(t.value->>'title') having count(*)>1)
    or exists (select 1 from jsonb_array_elements(v_draft.tasks) t(value) group by t.value->>'key' having count(*)>1) then raise exception 'DRAFT_INVALID'; end if;
  for v_task in select value from jsonb_array_elements(v_draft.tasks) loop
    if nullif(btrim(v_task->>'title'),'') is null or char_length(v_task->>'title')>40 or nullif(v_task->>'key','') is null
      or v_task->>'deadline' is null or (v_task->>'deadline')::date not between v_ms.start_date and v_ms.end_date
      or (v_task->>'deadline')::date < (clock_timestamp() at time zone 'Asia/Taipei')::date
      or jsonb_typeof(v_task->'assignees') is distinct from 'array' or coalesce(jsonb_array_length(v_task->'assignees'),0)=0
      or jsonb_typeof(v_task->'evidence') is distinct from 'array' then raise exception 'DRAFT_INVALID'; end if;
    if exists (select 1 from jsonb_array_elements(v_task->'assignees') a(value) group by a.value->>'memberId' having count(*)>1) then raise exception 'DRAFT_INVALID'; end if;
    v_evidence := array(select distinct value::integer from jsonb_array_elements_text(v_task->'evidence') order by value::integer);
    if cardinality(v_evidence)>0 and (v_draft.import_id is null or exists (
      select 1 from unnest(v_evidence) e(idx) where not exists(select 1 from public.transcript_messages m where m.import_id=v_draft.import_id and m.idx=e.idx)
    )) then raise exception 'DRAFT_INVALID'; end if;
    v_tid := (v_task->>'taskId')::uuid;
    if v_tid is null then
      insert into public.tasks(project_id,milestone_id,draft_id,title,deadline,report_every_days,report_time,evidence)
      values(v_pid,v_mid,p_draft_id,v_task->>'title',(v_task->>'deadline')::date,null,'21:00',v_evidence)
      returning id,report_every_days,report_time into v_tid,v_days,v_time;
    else
      if v_tid=any(v_seen) then raise exception 'DRAFT_INVALID'; end if;
      -- Only currently active tasks in this milestone are reusable. Never trust frequency fields in a draft.
      update public.tasks set draft_id=p_draft_id,title=v_task->>'title',deadline=(v_task->>'deadline')::date,evidence=v_evidence
        where id=v_tid and project_id=v_pid and milestone_id=v_mid and draft_id=v_active
        returning report_every_days,report_time into v_days,v_time;
      if not found then raise exception 'DRAFT_INVALID'; end if;
    end if;
    v_seen:=array_append(v_seen,v_tid);
    for v_assignee in select value from jsonb_array_elements(v_task->'assignees') loop
      if not exists(select 1 from public.members where id=(v_assignee->>'memberId')::uuid and project_id=v_pid) then raise exception 'DRAFT_INVALID'; end if;
      insert into public.task_assignees(task_id,member_id,part,joined_via)
      values(v_tid,(v_assignee->>'memberId')::uuid,v_assignee->>'part','initial')
      on conflict(task_id,member_id) do update set part=excluded.part;
    end loop;
    delete from public.task_assignees a where a.task_id=v_tid and not exists(select 1 from jsonb_array_elements(v_task->'assignees') j(value) where (j.value->>'memberId')::uuid=a.member_id);
    v_tasks:=v_tasks||jsonb_build_array(v_task||jsonb_build_object('taskId',v_tid,'reportEveryDays',v_days,'reportTime',left(v_time::text,5)));
  end loop;
  -- Omitted task rows remain historical, so future checkins do not lose references.
  update public.division_drafts set status='superseded',updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond')
    where milestone_id=v_mid and status='active';
  update public.division_drafts set status='active',tasks=v_tasks,updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond') where id=p_draft_id;
  -- Retain only evidence referenced by activated snapshots for this import, including historical versions.
  if v_draft.import_id is not null then
    delete from public.transcript_messages m where m.import_id=v_draft.import_id and not exists(
      select 1 from public.division_drafts d cross join lateral jsonb_array_elements(d.tasks) t(value)
      cross join lateral jsonb_array_elements_text(t.value->'evidence') e(value)
      where d.import_id=m.import_id and d.status in ('active','superseded') and e.value::integer=m.idx);
  end if;
  -- Lease row locked through the milestone row; cascade deletes private token.
  delete from public.milestone_locks where milestone_id=v_mid;
  -- D notification integration is intentionally not implemented here.
  return jsonb_build_object('status','active','draftId',p_draft_id,'milestoneId',v_mid,'taskCount',cardinality(v_seen));
end;
$$;

revoke all on function public.open_week2_draft(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.open_week2_draft(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.lock_week2_draft(uuid,uuid,uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.lock_week2_draft(uuid,uuid,uuid,timestamptz) to service_role;
revoke all on function public.update_week2_draft(uuid,uuid,uuid,timestamptz,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.update_week2_draft(uuid,uuid,uuid,timestamptz,jsonb,jsonb) to service_role;
revoke all on function public.activate_week2_draft(uuid,uuid,uuid,timestamptz,timestamptz,uuid[]) from public, anon, authenticated;
grant execute on function public.activate_week2_draft(uuid,uuid,uuid,timestamptz,timestamptz,uuid[]) to service_role;
