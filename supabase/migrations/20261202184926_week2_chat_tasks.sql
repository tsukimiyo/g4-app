-- owner: C | Week 2 chat and cross-project tasks. Additive rollout.
-- Requires week2_milestones_profiles_locks and week2_division.
create table public.channels (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  is_private boolean not null default false,
  is_default boolean not null default false,
  allow_ai boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (id, project_id),
  constraint channels_creator_fkey foreign key (created_by, project_id)
    references public.members(id, project_id) deferrable initially deferred,
  check (not is_default or not is_private)
);
create unique index channels_one_default_idx on public.channels(project_id) where is_default;
create index channels_project_idx on public.channels(project_id);

create table public.channel_members (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null,
  project_id uuid not null,
  member_id uuid not null,
  joined_at timestamptz not null default now(),
  unique (channel_id, member_id),
  constraint channel_members_channel_fkey foreign key (channel_id, project_id)
    references public.channels(id, project_id) on delete cascade,
  constraint channel_members_member_fkey foreign key (member_id, project_id)
    references public.members(id, project_id) on delete cascade
);
create index channel_members_member_idx on public.channel_members(member_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null,
  project_id uuid not null,
  sender_id uuid not null,
  content text not null check (char_length(btrim(content)) between 1 and 4000),
  created_at timestamptz not null default now(),
  constraint messages_channel_fkey foreign key (channel_id, project_id)
    references public.channels(id, project_id) on delete cascade,
  constraint messages_sender_fkey foreign key (sender_id, project_id)
    references public.members(id, project_id) deferrable initially deferred
);
create index messages_channel_time_idx on public.messages(channel_id, created_at, id);
create index task_assignees_member_idx on public.task_assignees(member_id);

-- Avoid recursive RLS: use a narrow boolean helper bound to auth.uid().
create function public.can_read_week2_channel(p_channel_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.channels c
    join public.members m on m.project_id=c.project_id and m.user_id=(select auth.uid())
    where c.id=p_channel_id and (not c.is_private or exists (
      select 1 from public.channel_members cm where cm.channel_id=c.id and cm.member_id=m.id
    ))
  );
$$;
revoke all on function public.can_read_week2_channel(uuid) from public, anon, authenticated;
grant execute on function public.can_read_week2_channel(uuid) to authenticated, service_role;

alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.messages enable row level security;
revoke all privileges on table public.channels, public.channel_members, public.messages from public, anon, authenticated, service_role;
grant select on table public.channels, public.channel_members, public.messages to authenticated;
grant select, insert, update, delete on table public.channels, public.channel_members, public.messages to service_role;
create policy channels_read on public.channels for select to authenticated using (public.can_read_week2_channel(id));
create policy channel_members_read on public.channel_members for select to authenticated using (public.can_read_week2_channel(channel_id));
create policy messages_read on public.messages for select to authenticated using (public.can_read_week2_channel(channel_id));
-- Keep default replica identity (opaque UUID primary keys only on DELETE).
alter publication supabase_realtime add table public.channels, public.channel_members, public.messages;

-- New projects and members are already created by transactional Week 1 RPCs.
-- Triggers extend those transactions without changing their API contracts.
create function public.week2_default_channel_on_project()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.channels(project_id,name,is_default) values(new.id,'全組',true);
  return new;
end;
$$;
create trigger week2_default_channel_on_project after insert on public.projects
for each row execute function public.week2_default_channel_on_project();
create function public.week2_public_channels_on_member()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.channel_members(channel_id,project_id,member_id)
    select c.id,new.project_id,new.id from public.channels c
    where c.project_id=new.project_id and not c.is_private
    on conflict(channel_id,member_id) do nothing;
  return new;
end;
$$;
create trigger week2_public_channels_on_member after insert on public.members
for each row execute function public.week2_public_channels_on_member();
revoke all on function public.week2_default_channel_on_project() from public, anon, authenticated;
revoke all on function public.week2_public_channels_on_member() from public, anon, authenticated;
-- No old division-data migration. Only add a default chat to existing projects.
insert into public.channels(project_id,name,is_default)
select p.id,'全組',true from public.projects p
on conflict(project_id) where is_default do nothing;
insert into public.channel_members(channel_id,project_id,member_id)
select c.id,c.project_id,m.id from public.channels c join public.members m on m.project_id=c.project_id
where not c.is_private on conflict(channel_id,member_id) do nothing;

-- Private channel creation and membership insert are atomic; serialize with join RPC.
create function public.create_week2_channel(p_project_id uuid,p_member_id uuid,p_name text,p_is_private boolean,p_member_ids uuid[],p_allow_ai boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare v_channel public.channels%rowtype;
begin
  perform 1 from public.projects where id=p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  if not exists(select 1 from public.members where id=p_member_id and project_id=p_project_id) then raise exception 'NOT_MEMBER'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 or p_is_private is null or p_allow_ai is null or p_member_ids is null
     or cardinality(p_member_ids)>10 or (not p_is_private and cardinality(p_member_ids)>0)
     or exists(select 1 from unnest(p_member_ids) as x(mid) where x.mid is null or not exists(select 1 from public.members m where m.id=x.mid and m.project_id=p_project_id)) then
    raise exception 'CHANNEL_INVALID';
  end if;
  insert into public.channels(project_id,name,is_private,allow_ai,created_by)
    values(p_project_id,btrim(p_name),p_is_private,p_allow_ai,p_member_id) returning * into v_channel;
  insert into public.channel_members(channel_id,project_id,member_id)
    select v_channel.id,p_project_id,m.id from public.members m where m.project_id=p_project_id
    and (not p_is_private or m.id=p_member_id or m.id=any(p_member_ids));
  return to_jsonb(v_channel);
end;
$$;
create function public.send_week2_message(p_project_id uuid,p_channel_id uuid,p_member_id uuid,p_content text)
returns jsonb language plpgsql set search_path = '' as $$
declare v_channel public.channels%rowtype; v_message public.messages%rowtype;
begin
  select * into v_channel from public.channels where id=p_channel_id and project_id=p_project_id for share;
  if not found then raise exception 'CHANNEL_NOT_FOUND'; end if;
  if not exists(select 1 from public.members where id=p_member_id and project_id=p_project_id) then raise exception 'NOT_MEMBER'; end if;
  if v_channel.is_private and not exists(select 1 from public.channel_members where channel_id=p_channel_id and member_id=p_member_id) then
    raise exception 'CHANNEL_NOT_FOUND';
  end if;
  if p_content is null or char_length(btrim(p_content)) not between 1 and 4000 then raise exception 'MESSAGE_INVALID'; end if;
  insert into public.messages(channel_id,project_id,sender_id,content) values(p_channel_id,p_project_id,p_member_id,btrim(p_content)) returning * into v_message;
  return to_jsonb(v_message);
end;
$$;
revoke all on function public.create_week2_channel(uuid,uuid,text,boolean,uuid[],boolean) from public, anon, authenticated;
revoke all on function public.send_week2_message(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.create_week2_channel(uuid,uuid,text,boolean,uuid[],boolean) to service_role;
grant execute on function public.send_week2_message(uuid,uuid,uuid,text) to service_role;

-- Read only, RLS remains active, and caller identity is never an input.
-- Omitted tasks remain historical in Week 2, so filter by ACTIVE draft.
create function public.list_week2_my_tasks()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',t.id,'projectId',p.id,'projectTitle',p.title,'course',p.course,
    'milestoneId',t.milestone_id,'milestoneName',ms.name,'draftId',t.draft_id,
    'title',t.title,'deadline',t.deadline,'progress',t.progress,
    'reportEveryDays',t.report_every_days,'reportTime',left(t.report_time::text,5),
    'createdAt',t.created_at,'part',a.part
  ) order by t.deadline,t.id),'[]'::jsonb)
  from public.members m
  join public.task_assignees a on a.member_id=m.id
  join public.tasks t on t.id=a.task_id and t.project_id=m.project_id
  join public.projects p on p.id=t.project_id
  join public.division_drafts d on d.id=t.draft_id and d.project_id=t.project_id and d.status='active'
  left join public.milestones ms on ms.id=t.milestone_id and ms.project_id=t.project_id
  where m.user_id=(select auth.uid());
$$;
revoke all on function public.list_week2_my_tasks() from public, anon, authenticated;
grant execute on function public.list_week2_my_tasks() to authenticated;
