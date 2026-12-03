-- owner: D | Week 2 report periods, re-report and anonymous review dispatch | spec-changes #37
-- Requires week2_checkins_reviews and week2_notifications_imports. Additive only.
-- The period rule mirrors lib/rules/report-schedule.ts (change both together).

-- ---------- Schedule anchor ----------
-- Periods restart from the moment the frequency was (re)set; older tasks fall back to created_at.
alter table public.tasks add column report_anchor_at timestamptz;

create function public.week2_task_report_anchor()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.report_every_days is not null and new.report_anchor_at is null then
      new.report_anchor_at := clock_timestamp();
    end if;
  elsif new.report_every_days is distinct from old.report_every_days
     or new.report_time is distinct from old.report_time then
    new.report_anchor_at := clock_timestamp();
  end if;
  return new;
end;
$$;
create trigger week2_task_report_anchor before insert or update of report_every_days, report_time
on public.tasks for each row execute function public.week2_task_report_anchor();
revoke all on function public.week2_task_report_anchor() from public, anon, authenticated;

-- ---------- Routine period ----------
-- Period k (k >= 1) is due at Taipei date(anchor) + k * N days, report_time.
-- A routine report fills the latest passed period if nobody reported it yet (late),
-- otherwise the next one (early). Joint assignees share one report per period.
create function public.week2_routine_period(p_task_id uuid, p_at timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_task public.tasks%rowtype;
  v_first timestamptz;
  v_step interval;
  v_last timestamptz;
  v_next timestamptz;
begin
  select * into v_task from public.tasks where id = p_task_id;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  if v_task.report_every_days is null then return null; end if;
  v_step := v_task.report_every_days * interval '1 day';
  v_first := (((coalesce(v_task.report_anchor_at, v_task.created_at) at time zone 'Asia/Taipei')::date
    + v_task.report_every_days) + v_task.report_time) at time zone 'Asia/Taipei';
  if p_at < v_first then
    v_next := v_first;
  else
    v_last := v_first + floor(extract(epoch from (p_at - v_first)) / extract(epoch from v_step)) * v_step;
    v_next := v_last + v_step;
    if not exists (select 1 from public.checkins
      where task_id = p_task_id and kind = 'routine' and period = v_last) then
      return v_last;
    end if;
  end if;
  if exists (select 1 from public.checkins
    where task_id = p_task_id and kind = 'routine' and period = v_next) then
    raise exception 'ROUTINE_ALREADY_REPORTED';
  end if;
  return v_next;
end;
$$;
revoke all on function public.week2_routine_period(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.week2_routine_period(uuid, timestamptz) to service_role;

-- Runs inside C's submit_week2_checkin transaction (task row already locked there).
create function public.week2_set_routine_period()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind = 'routine' and new.period is null then
    new.period := public.week2_routine_period(new.task_id, new.created_at);
  end if;
  return new;
end;
$$;
create trigger week2_set_routine_period before insert on public.checkins
for each row execute function public.week2_set_routine_period();
revoke all on function public.week2_set_routine_period() from public, anon, authenticated;

-- ---------- Re-report after a question (round 2) ----------
create function public.submit_week2_recheck(p_parent_id uuid, p_member_id uuid, p_progress integer,
  p_note text default null, p_request_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_parent public.checkins%rowtype;
  v_task public.tasks%rowtype;
  v_review public.reviews%rowtype;
  v_checkin public.checkins%rowtype;
  v_note text := nullif(btrim(p_note), '');
begin
  if p_progress is null or p_progress not in (0,10,25,50,75,90,100) or char_length(v_note) > 500 then
    raise exception 'CHECKIN_INVALID';
  end if;
  select * into v_parent from public.checkins where id = p_parent_id;
  if not found then raise exception 'CHECKIN_NOT_FOUND'; end if;
  -- Same lock order as submit_week2_checkin: project -> task.
  perform 1 from public.projects where id = v_parent.project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into v_task from public.tasks where id = v_parent.task_id for update;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  if v_parent.member_id <> p_member_id then raise exception 'NOT_REPORTER'; end if;
  if p_request_id is not null then
    select * into v_checkin from public.checkins where member_id = p_member_id and request_id = p_request_id;
    if found then
      if v_checkin.parent_checkin_id is distinct from p_parent_id or v_checkin.progress <> p_progress
        or v_checkin.note is distinct from v_note then raise exception 'CHECKIN_REQUEST_CONFLICT'; end if;
      return to_jsonb(v_checkin);
    end if;
  end if;
  if v_parent.round <> 1 then raise exception 'RECHECK_NOT_ALLOWED'; end if;
  select * into v_review from public.reviews
    where checkin_id = p_parent_id and kind = 'assigned' and result = 'question';
  if not found then raise exception 'RECHECK_NOT_ALLOWED'; end if;
  if v_review.recheck_due_at is null or v_review.recheck_due_at <= clock_timestamp() then
    raise exception 'RECHECK_EXPIRED';
  end if;
  if exists (select 1 from public.checkins where parent_checkin_id = p_parent_id) then
    raise exception 'RECHECK_EXISTS';
  end if;
  if not exists (select 1 from public.task_assignees where task_id = v_task.id and member_id = p_member_id) then
    raise exception 'NOT_ASSIGNEE';
  end if;
  if not exists (select 1 from public.division_drafts where id = v_task.draft_id and status = 'active') then
    raise exception 'TASK_INACTIVE';
  end if;
  insert into public.checkins(project_id, task_id, member_id, progress, note, kind, period, round,
    parent_checkin_id, request_id)
  values (v_parent.project_id, v_parent.task_id, p_member_id, p_progress, v_note, 'recheck',
    v_parent.period, 2, p_parent_id, p_request_id)
  returning * into v_checkin;
  update public.tasks set progress = p_progress where id = v_task.id;
  return to_jsonb(v_checkin);
end;
$$;
revoke all on function public.submit_week2_recheck(uuid,uuid,integer,text,uuid) from public, anon, authenticated;
grant execute on function public.submit_week2_recheck(uuid,uuid,integer,text,uuid) to service_role;

-- ---------- Review candidates ----------
-- Reports of the project still waiting for an assigned reviewer, on currently active tasks.
-- excludedReviewerId: for a re-report, the first-round reviewer (must not review again).
create function public.week2_review_candidates(p_project_id uuid, p_since timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'checkinId', c.id,
    'memberId', c.member_id,
    'kind', c.kind,
    'assigneeIds', coalesce((select jsonb_agg(a.member_id) from public.task_assignees a where a.task_id = c.task_id), '[]'::jsonb),
    'excludedReviewerId', (select r.reviewer_id from public.reviews r
      where r.checkin_id = c.parent_checkin_id and r.kind = 'assigned')
  ) order by c.created_at, c.id), '[]'::jsonb)
  from public.checkins c
  join public.tasks t on t.id = c.task_id
  join public.division_drafts d on d.id = t.draft_id and d.status = 'active'
  where c.project_id = p_project_id and c.created_at >= p_since
    and not exists (select 1 from public.reviews r where r.checkin_id = c.id and r.kind = 'assigned');
$$;
revoke all on function public.week2_review_candidates(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.week2_review_candidates(uuid, timestamptz) to service_role;
