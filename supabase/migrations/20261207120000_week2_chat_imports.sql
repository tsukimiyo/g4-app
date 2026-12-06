-- owner: D | Chat as a division source: "現在討論" and "聊天室匯入" | spec-changes #35
-- Additive only: nullable columns, one new index, one new function. Existing rows and functions are unchanged.

-- 1. Each transcript line may carry its own date (chat messages span several days).
--    null = use transcript_imports.meeting_date, which is what every existing row does.
alter table public.transcript_messages add column date date;

-- 2. A milestone's discussion channel ("{milestone} 討論分工"); at most one per milestone.
--    Deleting the milestone keeps the chat as an ordinary channel.
alter table public.channels
  add column milestone_id uuid,
  add constraint channels_milestone_project_fkey
    foreign key (milestone_id, project_id) references public.milestones(id, project_id)
    on delete set null (milestone_id);
create unique index channels_one_per_milestone_idx on public.channels(milestone_id) where milestone_id is not null;

-- 3. Imports read from a channel remember the last message they included,
--    so the next import of the same channel only reads newer messages.
alter table public.transcript_imports
  add column channel_id uuid,
  add column messages_until timestamptz,
  add constraint transcript_imports_channel_project_fkey
    foreign key (channel_id, project_id) references public.channels(id, project_id)
    on delete set null (channel_id);
create index transcript_imports_channel_idx on public.transcript_imports(channel_id) where channel_id is not null;

-- Returns the milestone's discussion channel, creating it (whole group, AI reading on) when missing.
-- Lock order matches create_week2_channel: project first.
create function public.ensure_week2_discussion_channel(p_project_id uuid, p_milestone_id uuid, p_member_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_name text;
  v_channel public.channels%rowtype;
  v_created jsonb;
begin
  perform 1 from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  if not exists(select 1 from public.members where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  select name into v_name from public.milestones where id = p_milestone_id and project_id = p_project_id;
  if not found then raise exception 'MILESTONE_NOT_FOUND'; end if;
  select * into v_channel from public.channels where milestone_id = p_milestone_id;
  if found then
    return jsonb_build_object('channel', to_jsonb(v_channel), 'created', false);
  end if;
  v_created := public.create_week2_channel(p_project_id, p_member_id,
    left(btrim(v_name), 94) || ' 討論分工', false, '{}'::uuid[], true);
  update public.channels set milestone_id = p_milestone_id
    where id = (v_created->>'id')::uuid returning * into v_channel;
  return jsonb_build_object('channel', to_jsonb(v_channel), 'created', true);
end;
$$;
revoke all on function public.ensure_week2_discussion_channel(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ensure_week2_discussion_channel(uuid,uuid,uuid) to service_role;
