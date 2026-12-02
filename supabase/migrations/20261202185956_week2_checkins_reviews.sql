-- owner: C | Week 2 checkins/reviews | spec-changes #37
-- Requires Week 2 milestones and division migrations. No destructive changes.
-- D owns scheduling, review assignment/results and recheck workflow.
alter table public.tasks add constraint tasks_id_project_unique unique (id,project_id);

create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid not null,
  member_id uuid not null,
  progress integer not null check (progress in (0,10,25,50,75,90,100)),
  note text check (note is null or char_length(btrim(note)) between 1 and 500),
  kind text not null check (kind in ('routine','free','recheck')),
  -- D supplies the canonical scheduled due timestamp; never trust a browser's period.
  period timestamptz,
  round integer not null default 1 check (round in (1,2)),
  parent_checkin_id uuid,
  request_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  unique (id,project_id,member_id),
  unique (id,task_id,project_id,member_id),
  constraint checkins_task_fkey foreign key (task_id,project_id)
    references public.tasks(id,project_id) on delete cascade,
  constraint checkins_member_fkey foreign key (member_id,project_id)
    references public.members(id,project_id) deferrable initially deferred,
  constraint checkins_parent_fkey foreign key (parent_checkin_id,task_id,project_id,member_id)
    references public.checkins(id,task_id,project_id,member_id) on delete cascade,
  check ((kind='recheck' and round=2 and parent_checkin_id is not null and parent_checkin_id<>id)
    or (kind in ('routine','free') and round=1 and parent_checkin_id is null)),
  check (kind<>'free' or period is null)
);
create index checkins_task_time_idx on public.checkins(task_id,created_at desc,id);
create index checkins_project_time_idx on public.checkins(project_id,created_at desc);
create index checkins_member_idx on public.checkins(member_id);
create unique index checkins_request_idx on public.checkins(member_id,request_id) where request_id is not null;
create unique index checkins_one_recheck_idx on public.checkins(parent_checkin_id) where parent_checkin_id is not null;
-- When D supplies period, only one routine report per task/period (joint assignees share it).
create unique index checkins_routine_period_idx on public.checkins(task_id,period)
  where kind='routine' and period is not null;

-- Private: even authenticated SELECT is forbidden, including reviewer_id and raw question.
-- D exposes allowlisted fields via authorized APIs, never returns raw review rows.
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  checkin_id uuid not null,
  checkin_member_id uuid not null,
  reviewer_id uuid not null,
  kind text not null default 'assigned' check (kind in ('assigned','manual')),
  round integer not null default 1 check (round in (1,2)),
  trigger_checkin_id uuid,
  result text check (result in ('ok','question')),
  question text check (question is null or char_length(btrim(question)) between 1 and 500),
  neutral_question text check (neutral_question is null or char_length(btrim(neutral_question)) between 1 and 1000),
  reviewed_at timestamptz,
  recheck_due_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  constraint reviews_checkin_fkey foreign key (checkin_id,project_id,checkin_member_id)
    references public.checkins(id,project_id,member_id) on delete cascade,
  constraint reviews_reviewer_fkey foreign key (reviewer_id,project_id)
    references public.members(id,project_id) deferrable initially deferred,
  constraint reviews_trigger_fkey foreign key (trigger_checkin_id,project_id,reviewer_id)
    references public.checkins(id,project_id,member_id) on delete cascade,
  check (reviewer_id<>checkin_member_id),
  check ((kind='assigned' and trigger_checkin_id is not null) or (kind='manual' and trigger_checkin_id is null)),
  check (trigger_checkin_id is null or trigger_checkin_id<>checkin_id),
  check (case result
    when 'ok' then reviewed_at is not null and question is null and neutral_question is null and recheck_due_at is null
    when 'question' then reviewed_at is not null and question is not null
    else result is null and reviewed_at is null and question is null and neutral_question is null and recheck_due_at is null end),
  unique (checkin_id,reviewer_id,kind)
);
create unique index reviews_one_assigned_idx on public.reviews(checkin_id) where kind='assigned';
create unique index reviews_one_per_submission_idx on public.reviews(trigger_checkin_id) where trigger_checkin_id is not null;
create index reviews_reviewer_pending_idx on public.reviews(reviewer_id,created_at) where result is null;
create index reviews_project_idx on public.reviews(project_id);

-- Private outbox: one job for every submitted report. D processes this atomically
-- with assignment (or records no eligible candidate); no external call in C's transaction.
create table public.checkin_review_jobs (
  checkin_id uuid primary key references public.checkins(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  processed_at timestamptz
);
create index checkin_review_jobs_pending_idx on public.checkin_review_jobs(created_at) where processed_at is null;

alter table public.checkins enable row level security;
alter table public.reviews enable row level security;
alter table public.checkin_review_jobs enable row level security;
revoke all privileges on table public.checkins,public.reviews,public.checkin_review_jobs from public,anon,authenticated,service_role;
grant select on public.checkins to authenticated;
grant select,insert,update,delete on public.checkins,public.reviews,public.checkin_review_jobs to service_role;
create policy checkins_read on public.checkins for select to authenticated using (public.is_member(project_id));
-- Only the public progress data is published. No review rows, reviewer IDs or job events.
alter publication supabase_realtime add table public.checkins;

-- Also enqueue D's future recheck inserts; the trigger runs in the report transaction.
create function public.week2_enqueue_checkin_review()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.checkin_review_jobs(checkin_id) values(new.id);
  return new;
end;
$$;
create trigger week2_enqueue_checkin_review after insert on public.checkins
for each row execute function public.week2_enqueue_checkin_review();
revoke all on function public.week2_enqueue_checkin_review() from public,anon,authenticated;

-- Serialize with activate_week2_draft and set_task_frequency (project -> task).
-- Only this server-side API accepts routine/free submissions; D handles rechecks separately.
create function public.submit_week2_checkin(p_task_id uuid,p_member_id uuid,p_progress integer,p_kind text,
  p_note text default null,p_request_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_pid uuid;
  v_task public.tasks%rowtype;
  v_checkin public.checkins%rowtype;
  v_note text := nullif(btrim(p_note),'');
begin
  if p_progress is null or p_progress not in (0,10,25,50,75,90,100)
    or p_kind is null or p_kind not in ('routine','free')
    or char_length(v_note)>500 then raise exception 'CHECKIN_INVALID'; end if;
  select project_id into v_pid from public.tasks where id=p_task_id;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  perform 1 from public.projects where id=v_pid for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into v_task from public.tasks where id=p_task_id and project_id=v_pid for update;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  if not exists(select 1 from public.members where id=p_member_id and project_id=v_pid) then raise exception 'NOT_MEMBER'; end if;
  if not exists(select 1 from public.task_assignees where task_id=p_task_id and member_id=p_member_id) then raise exception 'NOT_ASSIGNEE'; end if;
  if not exists(select 1 from public.division_drafts where id=v_task.draft_id and project_id=v_pid and status='active') then raise exception 'TASK_INACTIVE'; end if;
  if p_kind='routine' and v_task.report_every_days is null then raise exception 'FREQUENCY_NOT_SET'; end if;
  -- Optional idempotency for browser/network retries. Replays never update progress again.
  if p_request_id is not null then
    select * into v_checkin from public.checkins where member_id=p_member_id and request_id=p_request_id;
    if found then
      if v_checkin.task_id<>p_task_id or v_checkin.progress<>p_progress or v_checkin.kind<>p_kind or v_checkin.note is distinct from v_note then
        raise exception 'CHECKIN_REQUEST_CONFLICT';
      end if;
      return to_jsonb(v_checkin);
    end if;
  end if;
  -- period intentionally remains null until D's canonical schedule is integrated.
  insert into public.checkins(project_id,task_id,member_id,progress,note,kind,request_id)
    values(v_pid,p_task_id,p_member_id,p_progress,v_note,p_kind,p_request_id) returning * into v_checkin;
  update public.tasks set progress=p_progress where id=p_task_id;
  return to_jsonb(v_checkin);
end;
$$;
revoke all on function public.submit_week2_checkin(uuid,uuid,integer,text,text,uuid) from public,anon,authenticated;
grant execute on function public.submit_week2_checkin(uuid,uuid,integer,text,text,uuid) to service_role;
