-- owner: C | Week 2 historical deadlines and advisory MEMBER_NO_TASK
-- Preserve old migrations and all other validation rules.
create or replace function public.activate_week2_draft(p_draft_id uuid,p_member_id uuid,p_lock_token uuid,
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
  v_today date;
begin
  v_draft := public.lock_week2_draft(p_draft_id,p_member_id,p_lock_token,p_expected_updated_at);
  v_mid := v_draft.milestone_id; v_pid := v_draft.project_id;
  v_today := (clock_timestamp() at time zone 'Asia/Taipei')::date;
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
  -- MEMBER_NO_TASK is advisory in Week 2. Keep all structural checks.
  if exists (select 1 from jsonb_array_elements(v_draft.tasks) t(value) group by btrim(t.value->>'title') having count(*)>1)
    or exists (select 1 from jsonb_array_elements(v_draft.tasks) t(value) group by t.value->>'key' having count(*)>1) then raise exception 'DRAFT_INVALID'; end if;
  for v_task in select value from jsonb_array_elements(v_draft.tasks) loop
    if nullif(btrim(v_task->>'title'),'') is null or char_length(v_task->>'title')>40 or nullif(v_task->>'key','') is null
      or v_task->>'deadline' is null or (v_task->>'deadline')::date not between v_ms.start_date and v_ms.end_date
      or jsonb_typeof(v_task->'assignees') is distinct from 'array' or coalesce(jsonb_array_length(v_task->'assignees'),0)=0
      or jsonb_typeof(v_task->'evidence') is distinct from 'array' then raise exception 'DRAFT_INVALID'; end if;
    if exists (select 1 from jsonb_array_elements(v_task->'assignees') a(value) group by a.value->>'memberId' having count(*)>1) then raise exception 'DRAFT_INVALID'; end if;
    v_evidence := array(select distinct value::integer from jsonb_array_elements_text(v_task->'evidence') order by value::integer);
    if cardinality(v_evidence)>0 and (v_draft.import_id is null or exists (
      select 1 from unnest(v_evidence) e(idx) where not exists(select 1 from public.transcript_messages m where m.import_id=v_draft.import_id and m.idx=e.idx)
    )) then raise exception 'DRAFT_INVALID'; end if;
    v_tid := (v_task->>'taskId')::uuid;
    if v_tid is null then
      -- New tasks cannot start with an overdue deadline.
      if (v_task->>'deadline')::date < v_today then raise exception 'DRAFT_INVALID'; end if;
      insert into public.tasks(project_id,milestone_id,draft_id,title,deadline,report_every_days,report_time,evidence)
      values(v_pid,v_mid,p_draft_id,v_task->>'title',(v_task->>'deadline')::date,null,'21:00',v_evidence)
      returning id,report_every_days,report_time into v_tid,v_days,v_time;
    else
      if v_tid=any(v_seen) then raise exception 'DRAFT_INVALID'; end if;
      -- Only currently active tasks in this milestone are reusable. Never trust frequency fields in a draft.
      update public.tasks set draft_id=p_draft_id,title=v_task->>'title',deadline=(v_task->>'deadline')::date,evidence=v_evidence
        where id=v_tid and project_id=v_pid and milestone_id=v_mid and draft_id=v_active
          -- Existing historical deadlines are allowed only if the stored date is unchanged.
          -- Check in the same UPDATE, so the exception cannot authorize another task's date.
          and ((v_task->>'deadline')::date >= v_today or deadline=(v_task->>'deadline')::date)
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

revoke all on function public.activate_week2_draft(uuid,uuid,uuid,timestamptz,timestamptz,uuid[]) from public, anon, authenticated;
grant execute on function public.activate_week2_draft(uuid,uuid,uuid,timestamptz,timestamptz,uuid[]) to service_role;
