-- UI terminology only; preserve existing RPC behavior and privileges.

create or replace function public.claim_week3_ta_email(p_event_id uuid,p_sender text,p_site_url text)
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
    if coalesce(cardinality(p.ta_emails),0)=0 or nullif(btrim(p_sender),'') is null or nullif(btrim(p_site_url),'') is null then
      return jsonb_build_object('outcome','not_configured'); end if;
    select title into t_title from public.tasks where id=e.task_id;
    reason_label:=case e.reason when 'disputed' then '重新回報後仍有疑問' when 'missed' then '未在期限內重新回報' when 'report_missed' then '未補回報' when 'deadline_passed' then '任務截止日已過' when 'check_missed' then '未完成截止前回報' when 'help_unanswered' then '求助未獲接受' else '需要協調' end;
    insert into public.week3_ta_email_jobs(event_id,payload,simulated,first_attempt_at,next_attempt_at)
    values(e.id,jsonb_build_object('from',p_sender,'to',to_jsonb(p.ta_emails),'subject','[G4] 專題協調事件通知'||case when p.is_test then '（測試專題）' else '' end,
      'text',concat('助教您好：',chr(10),'專題：',p.title,chr(10),'任務：',t_title,chr(10),'原因：',reason_label,chr(10),'AI 輔助協調已逾期，尚未完成處理。',chr(10),'事件連結：',rtrim(p_site_url,'/'),'/p/',p.id,'/events/',e.id)),false,v_now,v_now)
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
  token:=gen_random_uuid();
  update public.week3_ta_email_jobs set state='sending',lease_token=token,lease_until=v_now+interval '2 minutes',attempts=attempts+1 where event_id=e.id;
  return jsonb_build_object('outcome','claimed','leaseToken',token,'simulated',j.simulated,'payload',j.payload);
end; $$;

create or replace function public.finish_week3_ta_email(p_event_id uuid,p_lease_token uuid,p_success boolean,p_provider_id text,p_error text)
returns boolean language plpgsql set search_path = '' as $$
declare e public.events%rowtype; j public.week3_ta_email_jobs%rowtype; v_now timestamptz; t_title text;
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
    if j.simulated then raise exception 'SIMULATED_EMAIL_NOT_ALLOWED'; end if;
    update public.events set emailed_at=v_now where id=e.id;
    update public.week3_ta_email_jobs set state='sent',provider_id=p_provider_id,last_error=null,lease_token=null,lease_until=null where event_id=e.id;
    select title into t_title from public.tasks where id=e.task_id;
    insert into public.notifications(project_id,member_id,kind,title,body,link,dedupe_key)
      select e.project_id,m.id,'event_emailed',left('「'||coalesce(t_title,'任務')||'」已寄信通知助教',100),
        'AI 輔助協調已逾期，已寄信通知助教。', '/p/'||e.project_id||'/events/'||e.id, 'event_emailed:'||e.id
      from public.members m where m.project_id=e.project_id
      on conflict(member_id,dedupe_key) do nothing;
  else
    update public.week3_ta_email_jobs set state='pending',last_error=left(coalesce(p_error,'SEND_FAILED'),200),
      next_attempt_at=v_now+interval '5 minutes',lease_token=null,lease_until=null where event_id=e.id;
  end if;
  return true;
end; $$;
