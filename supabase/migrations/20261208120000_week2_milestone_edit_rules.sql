-- owner: D (group decision 12/8) | spec-changes #29, #31, #32, #35
-- 1. A milestone can be deleted only while it has no tasks (drafts only).
-- 2. Name and dates can be edited. Moving the end date earlier pulls task deadlines that fall
--    after it back to the new end date; moving it later leaves tasks unchanged.
-- 3. The default "全組" chat allows AI reading (existing and new projects).
-- 4. A task cannot be reported (routine or free) before its report frequency is set.
-- Existing functions are replaced with the same signatures; nothing is dropped.

-- ---------- 1. Delete only empty milestones ----------
create or replace function public.delete_week2_milestone(
  p_project_id uuid, p_milestone_id uuid, p_member_id uuid
) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.milestones
    where id = p_milestone_id and project_id = p_project_id for update;
  if not found then raise exception 'MILESTONE_NOT_FOUND'; end if;
  if not exists (select 1 from public.members
    where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  if exists (select 1 from public.milestone_locks
    where milestone_id = p_milestone_id and expires_at > clock_timestamp()) then
    raise exception 'MILESTONE_EDITING';
  end if;
  if exists (select 1 from public.tasks where milestone_id = p_milestone_id) then
    raise exception 'MILESTONE_HAS_TASKS';
  end if;
  delete from public.milestones where id = p_milestone_id and project_id = p_project_id;
end;
$$;

-- ---------- 2. Edit name / dates ----------
-- Lock order matches activation: project -> milestone. Blocked while someone holds the edit lock,
-- so no open editor keeps working on stale dates.
create function public.update_week2_milestone(
  p_project_id uuid, p_milestone_id uuid, p_member_id uuid,
  p_name text, p_start_date date, p_end_date date
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_old public.milestones%rowtype;
  v_new public.milestones%rowtype;
  v_clamped integer := 0;
begin
  perform 1 from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into v_old from public.milestones
    where id = p_milestone_id and project_id = p_project_id for update;
  if not found then raise exception 'MILESTONE_NOT_FOUND'; end if;
  if not exists (select 1 from public.members
    where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  if exists (select 1 from public.milestone_locks
    where milestone_id = p_milestone_id and expires_at > clock_timestamp()) then
    raise exception 'MILESTONE_EDITING';
  end if;
  update public.milestones set
    name = coalesce(btrim(p_name), name),
    start_date = coalesce(p_start_date, start_date),
    end_date = coalesce(p_end_date, end_date)
    where id = p_milestone_id returning * into v_new;   -- check constraint: start_date <= end_date

  if v_new.end_date < v_old.end_date then
    update public.tasks set deadline = v_new.end_date
      where milestone_id = p_milestone_id and deadline > v_new.end_date;
    get diagnostics v_clamped = row_count;
    -- Keep the open draft and the active snapshot in step with tasks.
    update public.division_drafts d set
      tasks = (select coalesce(jsonb_agg(
          case when (t.value->>'deadline') > v_new.end_date::text
            then t.value || jsonb_build_object('deadline', v_new.end_date::text, 'deadlineText', null)
            else t.value end order by t.ord), '[]'::jsonb)
        from jsonb_array_elements(d.tasks) with ordinality t(value, ord)),
      updated_at = greatest(clock_timestamp(), d.updated_at + interval '1 microsecond')
      where d.milestone_id = p_milestone_id and d.status in ('draft', 'active')
        and exists (select 1 from jsonb_array_elements(d.tasks) x
          where (x->>'deadline') > v_new.end_date::text);
  end if;
  return jsonb_build_object('milestone', to_jsonb(v_new), 'clampedTasks', v_clamped);
end;
$$;
revoke all on function public.update_week2_milestone(uuid,uuid,uuid,text,date,date) from public, anon, authenticated;
grant execute on function public.update_week2_milestone(uuid,uuid,uuid,text,date,date) to service_role;

-- ---------- 3. Default group chat allows AI reading ----------
create or replace function public.week2_default_channel_on_project()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.channels(project_id,name,is_default,allow_ai) values(new.id,'全組',true,true);
  return new;
end;
$$;
update public.channels set allow_ai = true where is_default and not allow_ai;

-- ---------- 4. No report before the frequency is set ----------
-- submit_week2_checkin already rejects routine reports; this also covers free reports.
-- Re-reports answer a question on an earlier report and are not affected.
create or replace function public.week2_set_routine_period()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind in ('routine', 'free') and exists (select 1 from public.tasks
    where id = new.task_id and report_every_days is null) then
    raise exception 'FREQUENCY_NOT_SET';
  end if;
  if new.kind = 'routine' and new.period is null then
    new.period := public.week2_routine_period(new.task_id, new.created_at);
  end if;
  return new;
end;
$$;
