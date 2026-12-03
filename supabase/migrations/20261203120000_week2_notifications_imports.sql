-- owner: D | Week 2 notifications + transcript import into a milestone | spec-changes #29, #31, #34
-- Requires week2_milestones_profiles_locks, week2_milestone_leases and week2_division. Additive only.

-- ---------- In-app notifications (spec-changes #34) ----------
-- One row per recipient. Written only by server APIs (service_role); members read their own rows.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  member_id uuid not null,
  kind text not null check (kind ~ '^[a-z_]{1,40}$'),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  body text check (body is null or char_length(body) <= 500),
  link text check (link is null or (link like '/%' and char_length(link) <= 300)),
  -- Optional idempotency key for scheduled reminders (cron may run the same period twice).
  dedupe_key text check (dedupe_key is null or char_length(dedupe_key) <= 200),
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  constraint notifications_member_fkey foreign key (member_id, project_id)
    references public.members(id, project_id) on delete cascade
);
create index notifications_member_time_idx on public.notifications(member_id, created_at desc, id);
create index notifications_unread_idx on public.notifications(member_id) where read_at is null;
create index notifications_project_idx on public.notifications(project_id);
-- Plain (not partial) so PostgREST upsert can target it; NULL keys never conflict.
alter table public.notifications add constraint notifications_member_dedupe_key unique (member_id, dedupe_key);

alter table public.notifications enable row level security;
revoke all privileges on table public.notifications from public, anon, authenticated, service_role;
grant select on public.notifications to authenticated;
grant select, insert, update, delete on public.notifications to service_role;
create policy notifications_read_own on public.notifications for select to authenticated
  using (member_id in (select m.id from public.members m where m.user_id = (select auth.uid())));
-- Realtime respects the select policy, so each member only receives their own rows.
alter publication supabase_realtime add table public.notifications;

-- ---------- Transcript extract into a milestone draft (spec-changes #29, #31) ----------
-- Appends AI-extracted tasks to the lock holder's open milestone draft in one transaction.
-- The draft keeps one import_id for evidence: carried-over tasks whose evidence points to a
-- different import lose their evidence (their transcript lines cannot be resolved any more).
create function public.merge_week2_extract(p_import_id uuid, p_member_id uuid, p_lock_token uuid,
  p_tasks jsonb, p_open_questions jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_import public.transcript_imports%rowtype;
  v_opened jsonb;
  v_draft public.division_drafts%rowtype;
  v_existing jsonb;
begin
  if jsonb_typeof(p_tasks) is distinct from 'array' or jsonb_typeof(p_open_questions) is distinct from 'array' then
    raise exception 'DRAFT_INVALID';
  end if;
  select * into v_import from public.transcript_imports where id = p_import_id;
  if not found then raise exception 'IMPORT_NOT_FOUND'; end if;
  if v_import.milestone_id is null then raise exception 'MILESTONE_REQUIRED'; end if;
  -- Same lock order as C's functions: project -> milestone -> draft.
  perform 1 from public.projects where id = v_import.project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  -- open_week2_draft asserts the lease and returns the open draft (or a copy of the active tasks).
  v_opened := public.open_week2_draft(v_import.project_id, v_import.milestone_id, p_member_id, p_lock_token);
  select * into v_draft from public.division_drafts where id = (v_opened->>'id')::uuid for update;
  if not found or v_draft.status <> 'draft' then raise exception 'DRAFT_LOCKED'; end if;
  v_existing := coalesce(v_draft.tasks, '[]'::jsonb);
  if v_draft.import_id is distinct from p_import_id then
    select coalesce(jsonb_agg(t.value || jsonb_build_object('evidence', '[]'::jsonb) order by t.ord), '[]'::jsonb)
      into v_existing from jsonb_array_elements(v_existing) with ordinality t(value, ord);
  end if;
  update public.division_drafts set
    tasks = v_existing || p_tasks,
    open_questions = coalesce(open_questions, '[]'::jsonb) || p_open_questions,
    import_id = p_import_id,
    source = 'txt',
    updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
    where id = v_draft.id returning * into v_draft;
  return to_jsonb(v_draft);
end;
$$;
revoke all on function public.merge_week2_extract(uuid,uuid,uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.merge_week2_extract(uuid,uuid,uuid,jsonb,jsonb) to service_role;
