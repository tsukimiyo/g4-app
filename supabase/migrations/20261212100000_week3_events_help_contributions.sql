-- owner: C | Week 3 | spec-changes #44, #45 (12/10 supersedes 12/9).
-- Additive schema only. D owns event scheduling / time travel; E owns AI output.
-- Timestamps are the source of truth; status / severity are derived, not writable.

-- Allow the adopted draft reference to enforce the same project.
alter table public.division_drafts
  add constraint division_drafts_id_project_id_key unique (id, project_id);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid not null,
  type text not null default 'coordination' check (type in ('help', 'coordination')),
  reason text not null check (reason in (
    'disputed', 'missed', 'report_missed', 'deadline_passed', 'check_missed', 'help_unanswered'
  )),
  -- D supplies a stable key for each occurrence; not a reviewer identifier.
  source_key text not null check (char_length(btrim(source_key)) between 1 and 500),
  involved_member_ids uuid[] not null default '{}',
  coordinator_id uuid,
  started_at timestamptz not null default clock_timestamp(),
  red_at timestamptz,
  resolved_at timestamptz,
  emailed_at timestamptz,
  end_vote_started_by uuid,
  end_vote_started_at timestamptz,
  ai_summary text,
  ai_proposals jsonb not null default '[]'::jsonb,
  proposal_version integer not null default 0 check (proposal_version >= 0),
  adopted_proposal_id text,
  adopted_draft_id uuid,
  status text generated always as (
    case when resolved_at is not null then 'resolved'
         when emailed_at is not null then 'emailed'
         when coordinator_id is not null then 'coordinating'
         else 'open' end
  ) stored,
  severity text generated always as (
    case when red_at is null then 'orange' else 'red' end
  ) stored,
  unique (id, project_id),
  unique (project_id, source_key),
  constraint events_task_fkey foreign key (task_id, project_id)
    references public.tasks(id, project_id) on delete cascade,
  constraint events_coordinator_fkey foreign key (coordinator_id, project_id)
    references public.members(id, project_id) deferrable initially deferred,
  constraint events_end_vote_member_fkey foreign key (end_vote_started_by, project_id)
    references public.members(id, project_id) deferrable initially deferred,
  constraint events_adopted_draft_fkey foreign key (adopted_draft_id, project_id)
    references public.division_drafts(id, project_id) on delete set null (adopted_draft_id),
  check (red_at is null or red_at >= started_at),
  check (resolved_at is null or resolved_at >= coalesce(red_at, started_at)),
  check (emailed_at is null or (red_at is not null and emailed_at >= red_at)),
  check (resolved_at is null or emailed_at is null),
  check ((end_vote_started_by is null) = (end_vote_started_at is null)),
  check (end_vote_started_at is null or end_vote_started_at >= started_at),
  check (case when jsonb_typeof(ai_proposals) = 'array'
              then jsonb_array_length(ai_proposals) in (0, 3) else false end),
  check (proposal_version > 0 or ai_proposals = '[]'::jsonb),
  check (red_at is not null or (proposal_version = 0 and ai_proposals = '[]'::jsonb)),
  check (adopted_proposal_id is null or (red_at is not null and proposal_version > 0)),
  check (adopted_draft_id is null or adopted_proposal_id is not null)
);
create index events_project_time_idx on public.events(project_id, started_at desc);
create index events_task_idx on public.events(task_id);
create index events_open_orange_idx on public.events(started_at)
  where red_at is null and resolved_at is null and emailed_at is null;
create index events_open_red_idx on public.events(red_at)
  where red_at is not null and resolved_at is null and emailed_at is null;

-- Snapshot of the people involved; never store anonymous reviewer identities.
create function public.week3_check_event_involved_members()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from unnest(new.involved_member_ids) as x(mid)
    where x.mid is null or not exists (
      select 1 from public.members m where m.id = x.mid and m.project_id = new.project_id
    )
  ) then raise exception 'EVENT_MEMBER_INVALID'; end if;
  return new;
end;
$$;
create trigger week3_check_event_involved_members
before insert or update of involved_member_ids, project_id on public.events
for each row execute function public.week3_check_event_involved_members();
revoke all on function public.week3_check_event_involved_members() from public, anon, authenticated;

create table public.event_votes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  member_id uuid not null,
  vote_type text not null check (vote_type in ('end', 'proposal')),
  -- End vote = version 0. Proposal votes use events.proposal_version (>= 1).
  version integer not null default 0,
  choice text not null check (char_length(btrim(choice)) between 1 and 200),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (event_id, member_id, vote_type, version),
  constraint event_votes_event_fkey foreign key (event_id, project_id)
    references public.events(id, project_id) on delete cascade,
  constraint event_votes_member_fkey foreign key (member_id, project_id)
    references public.members(id, project_id) deferrable initially deferred,
  check ((vote_type = 'end' and version = 0 and choice in ('yes','no'))
      or (vote_type = 'proposal' and version > 0)),
  check (updated_at >= created_at)
);
create index event_votes_round_idx on public.event_votes(event_id, vote_type, version);

-- One parent per help action, one private child per recipient. Lock the parent
-- in the future accept/decline/timeout RPC before reading/updating any answers.
create table public.help_request_groups (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid not null,
  requester_id uuid not null,
  content text not null check (char_length(btrim(content)) between 1 and 500),
  status text not null default 'pending' check (status in ('pending','accepted','coordinated')),
  asked_at timestamptz not null default clock_timestamp(),
  closed_at timestamptz,
  event_id uuid,
  unique (id, project_id),
  constraint help_groups_task_fkey foreign key (task_id, project_id)
    references public.tasks(id, project_id) on delete cascade,
  constraint help_groups_requester_fkey foreign key (requester_id, project_id)
    references public.members(id, project_id) deferrable initially deferred,
  constraint help_groups_event_fkey foreign key (event_id, project_id)
    references public.events(id, project_id) on delete cascade,
  check ((status = 'pending') = (closed_at is null)),
  check ((status = 'coordinated') = (event_id is not null)),
  check (closed_at is null or closed_at >= asked_at)
);
create unique index help_groups_pending_once_idx on public.help_request_groups(task_id, requester_id)
  where status = 'pending';
create index help_groups_pending_time_idx on public.help_request_groups(asked_at) where status = 'pending';
create index help_groups_requester_idx on public.help_request_groups(requester_id);

create table public.help_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  recipient_id uuid not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  responded_at timestamptz,
  unique (group_id, recipient_id),
  constraint help_requests_group_fkey foreign key (group_id, project_id)
    references public.help_request_groups(id, project_id) on delete cascade,
  constraint help_requests_recipient_fkey foreign key (recipient_id, project_id)
    references public.members(id, project_id) deferrable initially deferred,
  check ((status = 'pending') = (responded_at is null))
);
-- Database-level backstop: at most one accepted recipient in each group.
create unique index help_requests_one_accept_idx on public.help_requests(group_id) where status = 'accepted';
create index help_requests_recipient_idx on public.help_requests(recipient_id);

create table public.contributions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  member_id uuid not null,
  kind text not null check (kind in ('owner','help','takeover','coordination')),
  content text not null check (char_length(btrim(content)) between 1 and 2000),
  task_id uuid,
  event_id uuid,
  -- Use a deterministic key when recording from an API or scheduled job.
  source_key text not null check (char_length(btrim(source_key)) between 1 and 500),
  created_at timestamptz not null default clock_timestamp(),
  unique (project_id, member_id, kind, source_key),
  constraint contributions_member_fkey foreign key (member_id, project_id)
    references public.members(id, project_id) deferrable initially deferred,
  constraint contributions_task_fkey foreign key (task_id, project_id)
    references public.tasks(id, project_id) on delete cascade,
  constraint contributions_event_fkey foreign key (event_id, project_id)
    references public.events(id, project_id) on delete cascade,
  check (task_id is not null or event_id is not null),
  check (kind <> 'coordination' or event_id is not null),
  check (kind = 'coordination' or task_id is not null)
);
create index contributions_project_member_idx on public.contributions(project_id, member_id, created_at);
create index contributions_task_idx on public.contributions(task_id);
create index contributions_event_idx on public.contributions(event_id);

alter table public.channels add column event_id uuid;
alter table public.channels add constraint channels_event_fkey foreign key (event_id, project_id)
  references public.events(id, project_id) on delete cascade;
alter table public.channels add constraint channels_event_public_check
  check (event_id is null or (not is_private and not is_default and allow_ai));
create unique index channels_one_event_idx on public.channels(event_id) where event_id is not null;

-- Existing send_week2_message and any other server-side message insertion
-- respect closed events without changing the chat RPC contract.
create function public.week3_guard_event_message()
returns trigger language plpgsql set search_path = '' as $$
declare v_event public.events%rowtype;
begin
  select e.* into v_event from public.events e
  join public.channels c on c.event_id = e.id and c.project_id = e.project_id
  where c.id = new.channel_id and c.project_id = new.project_id
  for update of e;
  if found and (v_event.resolved_at is not null or v_event.emailed_at is not null) then
    raise exception 'CHANNEL_READ_ONLY';
  end if;
  return new;
end;
$$;
create trigger week3_guard_event_message before insert on public.messages
for each row execute function public.week3_guard_event_message();
revoke all on function public.week3_guard_event_message() from public, anon, authenticated;

-- Follow existing Week 2 Data API grants: no authenticated writes.
alter table public.events enable row level security;
alter table public.event_votes enable row level security;
alter table public.help_request_groups enable row level security;
alter table public.help_requests enable row level security;
alter table public.contributions enable row level security;
revoke all privileges on table public.events, public.event_votes, public.help_request_groups,
  public.help_requests, public.contributions from public, anon, authenticated, service_role;
grant select on table public.events, public.event_votes, public.help_request_groups,
  public.help_requests, public.contributions to authenticated;
grant select, insert, update, delete on table public.events, public.event_votes, public.help_request_groups,
  public.help_requests, public.contributions to service_role;

create policy events_read on public.events for select to authenticated using (public.is_member(project_id));
create policy event_votes_read on public.event_votes for select to authenticated using (public.is_member(project_id));
create policy contributions_read on public.contributions for select to authenticated using (public.is_member(project_id));

-- Unlike ordinary project data, individual help invitations are private.
-- The group row contains aggregate status only; no recipient IDs or vote list.
create policy help_requests_read on public.help_requests for select to authenticated using (
  exists (select 1 from public.members m where m.id = recipient_id
    and m.project_id = help_requests.project_id and m.user_id = (select auth.uid()))
);
create policy help_groups_read on public.help_request_groups for select to authenticated using (
  exists (select 1 from public.members m where m.id = requester_id
    and m.project_id = help_request_groups.project_id and m.user_id = (select auth.uid()))
  or exists (select 1 from public.help_requests h
    where h.group_id = help_request_groups.id and h.project_id = help_request_groups.project_id)
);
-- The subquery above is evaluated under the child's RLS policy (own invitation only).
-- Keep default replica identity; do not publish full old rows for private replies.
alter publication supabase_realtime add table public.events, public.event_votes,
  public.help_request_groups, public.help_requests, public.contributions;
