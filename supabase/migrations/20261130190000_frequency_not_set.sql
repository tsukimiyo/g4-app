-- owner: D（經全組同意，修改 C 的 activate_draft）。spec-changes #27
-- 回報頻率「還沒設定」要和「設定成每 7 天」分得出來：
-- 1. tasks.report_every_days 可以是 null（= 負責人還沒在回報頻率頁儲存），拿掉預設值 7
-- 2. activate_draft：草稿沒有給頻率時寫入 null，不再補 7（其餘邏輯與 20261128145618 完全相同）
-- 已存在的任務維持原值（分不出當初是不是預設值）。向下相容：舊版程式只會寫入 1–14 的值。

alter table public.tasks
  alter column report_every_days drop not null,
  alter column report_every_days drop default;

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
  if v_draft.status <> 'pending' then raise exception 'DRAFT_LOCKED'; end if;
  if exists (select 1 from public.division_drafts where project_id = v_pid and status = 'active' and version > v_draft.version) then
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
    where project_id = v_pid and status = 'active' and id <> p_draft_id;
  update public.division_drafts set status = 'active', tasks = v_tasks,
    updated_at = greatest(clock_timestamp(),updated_at + interval '1 microsecond') where id = p_draft_id;
  if v_draft.import_id is not null then
    delete from public.transcript_messages where import_id = v_draft.import_id and not (idx = any(v_all_evidence));
  end if;
end;
$function$;
