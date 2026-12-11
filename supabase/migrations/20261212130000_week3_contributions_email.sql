-- owner C | Week 3 contributions + private TA notification outbox.
-- Additive; preserves the Phase 1-5 schemas and RPC contracts.
-- No historical owner backfill: current assignees cannot establish past completion.
create function public.week3_record_help_contribution()
returns trigger language plpgsql set search_path = '' as $$
declare g public.help_request_groups%rowtype;
begin
  if new.status <> 'accepted' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' then return new; end if;
  select * into g from public.help_request_groups where id = new.group_id;
  if not exists (select 1 from public.task_assignees a where a.task_id=g.task_id and a.member_id=new.recipient_id) then
    return new;
  end if;
  insert into public.contributions(project_id,member_id,kind,content,task_id,source_key)
  values(g.project_id,new.recipient_id,'help','接受協助並加入共同負責（尚非完工）',g.task_id,'help:'||g.id)
  on conflict(project_id,member_id,kind,source_key) do nothing;
  return new;
end; $$;
create trigger week3_record_help_contribution after insert or update of status on public.help_requests
for each row execute function public.week3_record_help_contribution();

create function public.week3_record_owner_contribution()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.progress <> 100 then return new; end if;
  insert into public.contributions(project_id,member_id,kind,content,task_id,source_key,created_at)
  select new.project_id,a.member_id,'owner',left('任務回報完工：'||t.title||case when nullif(btrim(a.part),'') is null then '' else '（負責部分：'||a.part||'）' end,2000),t.id,'owner:'||t.id,new.created_at
  from public.tasks t join public.task_assignees a on a.task_id=t.id
  join public.division_drafts d on d.id=t.draft_id and d.status='active'
  where t.id=new.task_id and t.project_id=new.project_id
  on conflict(project_id,member_id,kind,source_key) do nothing;
  return new;
end; $$;
create trigger week3_record_owner_contribution after insert on public.checkins
for each row execute function public.week3_record_owner_contribution();

-- Capture the live owners immediately before activation changes the problem task.
-- Unlike the previous draft JSON, this includes owners added via help.
alter table public.events add column takeover_previous_owner_ids uuid[];
create function public.week3_capture_takeover_owners()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.draft_id is not distinct from old.draft_id then return new; end if;
  update public.events e set takeover_previous_owner_ids = coalesce(
    (select array_agg(a.member_id) from public.task_assignees a where a.task_id=old.id),'{}'::uuid[])
  where e.task_id=old.id and e.adopted_draft_id=new.draft_id and e.resolved_at is null and e.emailed_at is null;
  return new;
end; $$;
create trigger week3_capture_takeover_owners before update of draft_id on public.tasks
for each row execute function public.week3_capture_takeover_owners();

-- Runs after week3_resolve_on_draft_activation (trigger name order).
-- Old draft JSON still has null taskId for newly created tasks; match stable keys.
create function public.week3_z_record_takeovers()
returns trigger language plpgsql set search_path = '' as $$
declare e public.events%rowtype; original_owners uuid[];
begin
  if new.status<>'active' or old.status='active' then return new; end if;
  select * into e from public.events where adopted_draft_id=new.id;
  if not found or e.resolved_at is null then return new; end if;
  original_owners := coalesce(e.takeover_previous_owner_ids,
    (select array_agg(member_id) from public.task_assignees where task_id=e.task_id),'{}'::uuid[]);
  insert into public.contributions(project_id,member_id,kind,content,task_id,event_id,source_key)
  select new.project_id,a.member_id,'takeover',left('分工生效後接手：'||t.title||case when nullif(btrim(a.part),'') is null then '' else '（負責部分：'||a.part||'）' end,2000),t.id,e.id,'takeover:'||e.id||':'||t.id
  from jsonb_array_elements(new.tasks) j(value)
  join public.tasks t on t.id=(j.value->>'taskId')::uuid and t.draft_id=new.id and t.project_id=new.project_id
  join public.task_assignees a on a.task_id=t.id
  where not (a.member_id=any(original_owners))
    and (t.id=e.task_id or exists(select 1 from jsonb_array_elements(old.tasks) b(value)
      where b.value->>'key'=j.value->>'key' and b.value->>'taskId' is null))
  on conflict(project_id,member_id,kind,source_key) do nothing;
  -- Keep the transient snapshot out of the long-lived event record.
  update public.events set takeover_previous_owner_ids=null where id=e.id;
  return new;
end; $$;
create trigger week3_z_record_takeovers after update of status on public.division_drafts
for each row execute function public.week3_z_record_takeovers();

-- Server-only aggregate; never expose individual anonymous review identities/results.
create function public.week3_contribution_counts(p_project_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('memberId',m.id,'displayName',m.display_name,
    'reportCount',coalesce(c.n,0),'reviewCount',coalesce(r.n,0)) order by m.display_name,m.id),'[]'::jsonb)
  from public.members m
  left join (select member_id,count(*) n from public.checkins where project_id=p_project_id group by member_id) c on c.member_id=m.id
  left join (select reviewer_id,count(*) n from public.reviews where project_id=p_project_id and reviewed_at is not null group by reviewer_id) r on r.reviewer_id=m.id
  where m.project_id=p_project_id;
$$;

-- Private outbox. Payload is frozen on the first claim for provider idempotency.
create table public.week3_ta_email_jobs (
  event_id uuid primary key references public.events(id) on delete cascade,
  payload jsonb not null,
  simulated boolean not null,
  state text not null default 'pending' check(state in ('pending','sending','sent','manual_review')),
  first_attempt_at timestamptz not null default clock_timestamp(),
  next_attempt_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  attempts integer not null default 0,
  provider_id text,
  last_error text,
  check ((state='sending')=(lease_token is not null and lease_until is not null))
);
alter table public.week3_ta_email_jobs enable row level security;
revoke all on public.week3_ta_email_jobs from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.week3_ta_email_jobs to service_role;

-- Must be called by the trusted cron/service only. Never trust a client time.
create function public.claim_week3_ta_email(p_event_id uuid,p_sender text,p_site_url text)
returns jsonb language plpgsql set search_path = '' as $$
declare e public.events%rowtype; p public.projects%rowtype; j public.week3_ta_email_jobs%rowtype;
  t_title text; reason_label text; v_now timestamptz; token uuid;
begin
  select * into e from public.events where id=p_event_id;
  if not found then return jsonb_build_object('outcome','missing'); end if;
  select * into p from public.projects where id=e.project_id for update;
  if not found then return jsonb_build_object('outcome','missing'); end if;
  select * into e from public.events where id=p_event_id for update;
  if not found then return jsonb_build_object('outcome','missing'); end if;
  v_now:=clock_timestamp();
  if e.emailed_at is not null then return jsonb_build_object('outcome','already_sent'); end if;
  if e.resolved_at is not null or e.red_at is null or e.red_at+interval '24 hours'>v_now then
    return jsonb_build_object('outcome','not_due'); end if;
  select * into j from public.week3_ta_email_jobs where event_id=e.id for update;
  if not found then
    if not p.is_test and (coalesce(cardinality(p.ta_emails),0)=0 or nullif(btrim(p_sender),'') is null or nullif(btrim(p_site_url),'') is null) then
      return jsonb_build_object('outcome','not_configured'); end if;
    select title into t_title from public.tasks where id=e.task_id;
    reason_label:=case e.reason when 'disputed' then '重新回報後仍有疑問' when 'missed' then '未在期限內重新回報' when 'report_missed' then '未補回報' when 'deadline_passed' then '任務截止日已過' when 'check_missed' then '未完成截止前檢查' when 'help_unanswered' then '求助未獲接受' else '需要協調' end;
    insert into public.week3_ta_email_jobs(event_id,payload,simulated)
    values(e.id,jsonb_build_object('from',p_sender,'to',to_jsonb(p.ta_emails),'subject','[G4] 專題協調事件通知',
      'text',concat('助教您好：',chr(10),'專題：',p.title,chr(10),'任務：',t_title,chr(10),'原因：',reason_label,chr(10),'紅色事件已逾期，尚未完成處理。',chr(10),'事件連結：',rtrim(p_site_url,'/'),'/p/',p.id,'/events/',e.id)),p.is_test)
    returning * into j;
  end if;
  if j.state='sent' then return jsonb_build_object('outcome','already_sent'); end if;
  if j.state='manual_review' then return jsonb_build_object('outcome','manual_review'); end if;
  if j.state='sending' and j.lease_until>v_now then return jsonb_build_object('outcome','busy'); end if;
  -- Resend's idempotency window is 24h; stop automatically before it expires.
  if j.first_attempt_at+interval '23 hours'<=v_now then
    update public.week3_ta_email_jobs set state='manual_review',lease_token=null,lease_until=null where event_id=e.id;
    return jsonb_build_object('outcome','manual_review'); end if;
  if j.next_attempt_at>v_now then return jsonb_build_object('outcome','retry_later'); end if;
  if j.simulated is distinct from p.is_test then return jsonb_build_object('outcome','not_configured'); end if;
  token:=gen_random_uuid();
  update public.week3_ta_email_jobs set state='sending',lease_token=token,lease_until=v_now+interval '2 minutes',attempts=attempts+1 where event_id=e.id;
  return jsonb_build_object('outcome','claimed','leaseToken',token,'simulated',j.simulated,'payload',j.payload);
end; $$;

create function public.finish_week3_ta_email(p_event_id uuid,p_lease_token uuid,p_success boolean,p_provider_id text,p_error text)
returns boolean language plpgsql set search_path = '' as $$
declare e public.events%rowtype; j public.week3_ta_email_jobs%rowtype; v_now timestamptz;
begin
  select * into e from public.events where id=p_event_id;
  if not found then return false; end if;
  perform 1 from public.projects where id=e.project_id for update;
  select * into e from public.events where id=p_event_id for update;
  if not found then return false; end if;
  select * into j from public.week3_ta_email_jobs where event_id=e.id for update;
  if not found or j.state<>'sending' or j.lease_token is distinct from p_lease_token then return false; end if;
  v_now:=clock_timestamp();
  if p_success then
    if nullif(btrim(p_provider_id),'') is null then raise exception 'EMAIL_PROVIDER_ID_REQUIRED'; end if;
    if e.resolved_at is not null or e.emailed_at is not null then raise exception 'EVENT_NOT_OPEN'; end if;
    update public.events set emailed_at=v_now where id=e.id;
    update public.week3_ta_email_jobs set state='sent',provider_id=p_provider_id,last_error=null,lease_token=null,lease_until=null where event_id=e.id;
  else
    update public.week3_ta_email_jobs set state='pending',last_error=left(coalesce(p_error,'SEND_FAILED'),200),
      next_attempt_at=v_now+interval '5 minutes',lease_token=null,lease_until=null where event_id=e.id;
  end if;
  return true;
end; $$;

revoke all on function public.week3_record_help_contribution(),public.week3_record_owner_contribution(),public.week3_capture_takeover_owners(),public.week3_z_record_takeovers(),public.week3_contribution_counts(uuid),public.claim_week3_ta_email(uuid,text,text),public.finish_week3_ta_email(uuid,uuid,boolean,text,text) from public,anon,authenticated;
grant execute on function public.week3_contribution_counts(uuid),public.claim_week3_ta_email(uuid,text,text),public.finish_week3_ta_email(uuid,uuid,boolean,text,text) to service_role;
