-- owner: C | Week 2 phase 1 | spec-changes #29, #31, #33, #36
-- Additive rollout: old projects stay untouched. After the Week 2 API cutover
-- and approved legacy cleanup, a later migration will enforce NOT NULL.
-- Existing Week 1 RPCs are deliberately unchanged in this phase.

-- 1. Same-project references for new tables.
alter table public.members
  add constraint members_id_project_id_key unique (id, project_id);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  start_date date not null,
  end_date date not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint milestones_date_range_check check (start_date <= end_date),
  constraint milestones_id_project_id_key unique (id, project_id),
  constraint milestones_creator_project_fkey
    foreign key (created_by, project_id) references public.members(id, project_id)
    deferrable initially deferred
);
create index milestones_project_id_idx on public.milestones(project_id);

-- 2. Milestone references. Nullable until the coordinated Week 2 cutover.
alter table public.transcript_imports
  add column milestone_id uuid,
  add constraint transcript_imports_milestone_project_fkey
    foreign key (milestone_id, project_id) references public.milestones(id, project_id)
    on delete cascade,
  add constraint transcript_imports_id_milestone_id_key unique (id, milestone_id);

alter table public.division_drafts
  add column milestone_id uuid,
  add constraint division_drafts_milestone_project_fkey
    foreign key (milestone_id, project_id) references public.milestones(id, project_id)
    on delete cascade,
  add constraint division_drafts_id_milestone_id_key unique (id, milestone_id),
  add constraint division_drafts_import_milestone_fkey
    foreign key (import_id, milestone_id) references public.transcript_imports(id, milestone_id)
    deferrable initially deferred;

alter table public.tasks
  add column milestone_id uuid,
  add constraint tasks_milestone_project_fkey
    foreign key (milestone_id, project_id) references public.milestones(id, project_id)
    on delete cascade,
  add constraint tasks_draft_milestone_fkey
    foreign key (draft_id, milestone_id) references public.division_drafts(id, milestone_id)
    deferrable initially deferred;

create index transcript_imports_milestone_id_idx on public.transcript_imports(milestone_id);
create index division_drafts_milestone_id_idx on public.division_drafts(milestone_id);
create index tasks_milestone_id_idx on public.tasks(milestone_id);

-- Keep UNIQUE(project_id, version) for the current version allocator.
-- NULL legacy rows are not affected by these new milestone constraints.
create unique index division_drafts_one_open_per_milestone_idx
  on public.division_drafts(milestone_id)
  where milestone_id is not null and status in ('draft', 'pending');
create unique index division_drafts_one_active_per_milestone_idx
  on public.division_drafts(milestone_id)
  where milestone_id is not null and status = 'active';

-- 3. User profile, separate from per-project membership.
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (btrim(display_name) <> ''),
  avatar_color text not null check (btrim(avatar_color) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. One lease per milestone. Only safe metadata is published to Realtime.
create table public.milestone_locks (
  milestone_id uuid primary key,
  project_id uuid not null,
  locked_by uuid not null,
  expires_at timestamptz not null default (now() + interval '120 seconds'),
  updated_at timestamptz not null default now(),
  constraint milestone_locks_milestone_project_fkey
    foreign key (milestone_id, project_id) references public.milestones(id, project_id)
    on delete cascade,
  constraint milestone_locks_member_project_fkey
    foreign key (locked_by, project_id) references public.members(id, project_id)
    on delete cascade,
  constraint milestone_locks_expiry_check check (expires_at > updated_at)
);
create index milestone_locks_project_id_idx on public.milestone_locks(project_id);

-- Private, one-to-one credential; never publish or expose to authenticated.
-- Future acquire/renew/release RPCs must update both rows atomically.
create table public.milestone_lock_tokens (
  milestone_id uuid primary key references public.milestone_locks(milestone_id) on delete cascade,
  lock_token uuid not null default gen_random_uuid()
);

-- Keep updated_at current for ordinary edits. Lock timestamps are explicitly
-- controlled by the future lease RPCs, not a generic trigger.
create function public.touch_week2_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;
create trigger milestones_touch_updated_at before update on public.milestones
  for each row execute function public.touch_week2_updated_at();
create trigger profiles_touch_updated_at before update on public.profiles
  for each row execute function public.touch_week2_updated_at();
revoke all on function public.touch_week2_updated_at() from public, anon, authenticated;

-- 5. Explicit Data API privileges: frontend reads only; writes via server API.
alter table public.milestones enable row level security;
alter table public.profiles enable row level security;
alter table public.milestone_locks enable row level security;
alter table public.milestone_lock_tokens enable row level security;

revoke all privileges on table public.milestones, public.profiles,
  public.milestone_locks, public.milestone_lock_tokens
  from public, anon, authenticated, service_role;
grant select on table public.milestones, public.profiles, public.milestone_locks
  to authenticated;
grant select, insert, update, delete on table public.milestones, public.profiles,
  public.milestone_locks, public.milestone_lock_tokens to service_role;

create policy "members read" on public.milestones
  for select to authenticated using (public.is_member(project_id));
create policy "members read" on public.milestone_locks
  for select to authenticated using (public.is_member(project_id));
create policy "self or teammates read" on public.profiles
  for select to authenticated using (
    user_id = (select auth.uid()) or exists (
      select 1 from public.members m
      where m.user_id = profiles.user_id and public.is_member(m.project_id)
    )
  );
-- No client policies for tokens, and no client write policies on any new table.

-- 6. Realtime. tasks and division_drafts were published in Week 1.
alter publication supabase_realtime add table
  public.milestones, public.profiles, public.milestone_locks,
  public.transcript_imports, public.task_assignees;
