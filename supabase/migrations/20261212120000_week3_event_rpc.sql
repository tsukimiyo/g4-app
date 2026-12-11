-- owner C | Event transactions. D owns scheduling/AI orchestration; E owns prompts.
-- Serialize mutations on project then event; all entry points are service-role only.
create function public.week3_event_channel(p_event_id uuid)
returns uuid language plpgsql set search_path = '' as $$
declare e public.events%rowtype; cid uuid;
begin
  select * into e from public.events where id=p_event_id;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  perform 1 from public.projects where id=e.project_id for update;
  select * into e from public.events where id=p_event_id for update;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  select id into cid from public.channels where event_id=e.id;
  if cid is not null then return cid; end if;
  if e.resolved_at is not null or e.emailed_at is not null or (e.red_at is null and e.coordinator_id is null) then
    raise exception 'EVENT_NOT_OPEN';
  end if;
  insert into public.channels(project_id,name,allow_ai,created_by,event_id)
    values(e.project_id,'協調事件',true,e.coordinator_id,e.id) returning id into cid;
  insert into public.channel_members(channel_id,project_id,member_id)
    select cid,e.project_id,m.id from public.members m where m.project_id=e.project_id;
  return cid;
end; $$;

create function public.mutate_week3_event(p_event_id uuid,p_member_id uuid,p_action text,p_choice text,p_version integer)
returns jsonb language plpgsql set search_path = '' as $$
declare e public.events%rowtype; v_now timestamptz; needed integer; votes integer; cid uuid;
begin
  select * into e from public.events where id=p_event_id;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  perform 1 from public.projects where id=e.project_id for update;
  select * into e from public.events where id=p_event_id for update;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  if not exists(select 1 from public.members where id=p_member_id and project_id=e.project_id) then raise exception 'NOT_MEMBER'; end if;
  v_now := clock_timestamp();
  if e.resolved_at is not null or e.emailed_at is not null then raise exception 'EVENT_NOT_OPEN'; end if;
  if v_now >= coalesce(e.red_at,e.started_at)+interval '24 hours' then raise exception 'EVENT_EXPIRED'; end if;
  -- Same majority as D's majorityNeeded; count current actual project members, not ballots.
  select count(*)::integer/2+1 into needed from public.members where project_id=e.project_id;
  if p_action='claim' then
    if e.red_at is not null then raise exception 'EVENT_WRONG_STAGE'; end if;
    if e.coordinator_id is not null and e.coordinator_id<>p_member_id then raise exception 'EVENT_ALREADY_CLAIMED'; end if;
    update public.events set coordinator_id=p_member_id where id=e.id;
    cid := public.week3_event_channel(e.id);
    -- D's recordsCoordination: self-coordination is provisionally not credited.
    if not (p_member_id=any(e.involved_member_ids)) then
      insert into public.contributions(project_id,member_id,kind,content,task_id,event_id,source_key)
      values(e.project_id,p_member_id,'coordination','出面協調事件',e.task_id,e.id,'coordination:'||e.id::text)
      on conflict(project_id,member_id,kind,source_key) do nothing;
    end if;
  elsif p_action in ('start_end','vote_end') then
    if e.red_at is not null or e.coordinator_id is null then raise exception 'EVENT_WRONG_STAGE'; end if;
    if p_action='start_end' then
      if e.end_vote_started_at is not null then raise exception 'END_VOTE_ALREADY_STARTED'; end if;
      update public.events set end_vote_started_at=v_now,end_vote_started_by=p_member_id where id=e.id;
      p_choice := 'yes';
    elsif e.end_vote_started_at is null then raise exception 'END_VOTE_NOT_STARTED'; end if;
    if p_choice is null or p_choice not in ('yes','no') then raise exception 'VOTE_INVALID'; end if;
    insert into public.event_votes(event_id,project_id,member_id,vote_type,version,choice,created_at,updated_at)
      values(e.id,e.project_id,p_member_id,'end',0,p_choice,v_now,v_now)
      on conflict(event_id,member_id,vote_type,version) do update set choice=excluded.choice,updated_at=excluded.updated_at;
    select count(*) into votes from public.event_votes v join public.members m on m.id=v.member_id and m.project_id=e.project_id
      where v.event_id=e.id and v.vote_type='end' and v.version=0 and v.choice='yes';
    if votes>=needed then update public.events set resolved_at=v_now where id=e.id; end if;
  elsif p_action='vote_proposal' then
    if e.red_at is null then raise exception 'EVENT_WRONG_STAGE'; end if;
    if e.adopted_proposal_id is not null then raise exception 'VOTE_ALREADY_FINALIZED'; end if;
    if p_version is distinct from e.proposal_version then raise exception 'STALE_PROPOSAL_VERSION'; end if;
    if p_version<1 or p_choice is null or not exists(select 1 from jsonb_array_elements(e.ai_proposals) j where j->>'id'=p_choice) then raise exception 'VOTE_INVALID'; end if;
    insert into public.event_votes(event_id,project_id,member_id,vote_type,version,choice,created_at,updated_at)
      values(e.id,e.project_id,p_member_id,'proposal',p_version,p_choice,v_now,v_now)
      on conflict(event_id,member_id,vote_type,version) do update set choice=excluded.choice,updated_at=excluded.updated_at;
    select count(*) into votes from public.event_votes v join public.members m on m.id=v.member_id and m.project_id=e.project_id
      where v.event_id=e.id and v.vote_type='proposal' and v.version=p_version and v.choice=p_choice;
    if votes>=needed then update public.events set adopted_proposal_id=p_choice where id=e.id; end if;
  else raise exception 'EVENT_ACTION_INVALID'; end if;
  select * into e from public.events where id=p_event_id;
  return to_jsonb(e);
end; $$;

-- D/E call only after generating three validated proposals. CAS rejects stale AI responses.
-- The canonical proposal envelope is an array of 3 objects with unique nonempty string ids.
create function public.publish_week3_proposals(p_event_id uuid,p_expected_version integer,p_proposals jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare e public.events%rowtype;
begin
  select * into e from public.events where id=p_event_id;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  perform 1 from public.projects where id=e.project_id for update;
  select * into e from public.events where id=p_event_id for update;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  if e.resolved_at is not null or e.emailed_at is not null or e.red_at is null then raise exception 'EVENT_NOT_OPEN'; end if;
  if clock_timestamp()>=e.red_at+interval '24 hours' then raise exception 'EVENT_EXPIRED'; end if;
  if e.adopted_proposal_id is not null then raise exception 'VOTE_ALREADY_FINALIZED'; end if;
  if p_expected_version is distinct from e.proposal_version then raise exception 'STALE_PROPOSAL_VERSION'; end if;
  if jsonb_typeof(p_proposals) is distinct from 'array' then raise exception 'PROPOSALS_INVALID'; end if;
  if jsonb_array_length(p_proposals)<>3 or exists(select 1 from jsonb_array_elements(p_proposals) j
    where jsonb_typeof(j) is distinct from 'object' or jsonb_typeof(j->'id') is distinct from 'string' or char_length(btrim(j->>'id')) not between 1 and 200)
    or (select count(distinct j->>'id') from jsonb_array_elements(p_proposals) j)<>3 then raise exception 'PROPOSALS_INVALID'; end if;
  perform public.week3_event_channel(e.id);
  delete from public.event_votes where event_id=e.id and vote_type='proposal';
  update public.events set ai_proposals=p_proposals,proposal_version=proposal_version+1 where id=e.id returning * into e;
  return to_jsonb(e);
end; $$;

-- After D/E creates and validates a normal Week 2 milestone draft, link it before exposing it.
create unique index events_adopted_draft_once_idx on public.events(adopted_draft_id) where adopted_draft_id is not null;
create function public.link_week3_event_draft(p_event_id uuid,p_expected_version integer,p_proposal_id text,p_draft_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare e public.events%rowtype; d public.division_drafts%rowtype;
begin
  select * into e from public.events where id=p_event_id;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  perform 1 from public.projects where id=e.project_id for update;
  select * into e from public.events where id=p_event_id for update;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  if e.resolved_at is not null or e.emailed_at is not null or e.red_at is null then raise exception 'EVENT_NOT_OPEN'; end if;
  if clock_timestamp()>=e.red_at+interval '24 hours' then raise exception 'EVENT_EXPIRED'; end if;
  if e.proposal_version is distinct from p_expected_version or e.adopted_proposal_id is null or e.adopted_proposal_id is distinct from p_proposal_id then raise exception 'STALE_PROPOSAL_VERSION'; end if;
  if e.adopted_draft_id is not null and e.adopted_draft_id<>p_draft_id then raise exception 'EVENT_DRAFT_ALREADY_LINKED'; end if;
  select * into d from public.division_drafts where id=p_draft_id and project_id=e.project_id for update;
  if not found or d.status<>'draft' or d.milestone_id is null or not exists(select 1 from public.tasks where id=e.task_id and milestone_id=d.milestone_id) then raise exception 'EVENT_DRAFT_INVALID'; end if;
  update public.events set adopted_draft_id=d.id where id=e.id returning * into e;
  return to_jsonb(e);
end; $$;

-- The existing activate_week2_draft RPC holds the project and milestone lock and
-- changes status to active before deleting the lease. Resolve in that transaction.
create function public.week3_resolve_on_draft_activation()
returns trigger language plpgsql set search_path = '' as $$
declare e public.events%rowtype; actor uuid; v_now timestamptz;
begin
  if new.status<>'active' or old.status='active' then return new; end if;
  select * into e from public.events where adopted_draft_id=new.id for update;
  if not found then return new; end if;
  if e.resolved_at is not null or e.emailed_at is not null or e.red_at is null or e.adopted_proposal_id is null then raise exception 'EVENT_NOT_OPEN'; end if;
  v_now:=clock_timestamp();
  if v_now>=e.red_at+interval '24 hours' then raise exception 'EVENT_EXPIRED'; end if;
  select locked_by into actor from public.milestone_locks where milestone_id=new.milestone_id and expires_at>v_now;
  if actor is null or (e.coordinator_id is not null and actor<>e.coordinator_id) then raise exception 'EVENT_SUBMIT_FORBIDDEN'; end if;
  update public.events set resolved_at=v_now where id=e.id;
  return new;
end; $$;
create trigger week3_resolve_on_draft_activation after update of status on public.division_drafts
  for each row execute function public.week3_resolve_on_draft_activation();

revoke all on function public.week3_event_channel(uuid),public.mutate_week3_event(uuid,uuid,text,text,integer),public.publish_week3_proposals(uuid,integer,jsonb),public.link_week3_event_draft(uuid,integer,text,uuid),public.week3_resolve_on_draft_activation() from public,anon,authenticated;
grant execute on function public.week3_event_channel(uuid),public.mutate_week3_event(uuid,uuid,text,text,integer),public.publish_week3_proposals(uuid,integer,jsonb),public.link_week3_event_draft(uuid,integer,text,uuid) to service_role;
