-- owner: D | 12/13 全組實測後的修正（C 的事件 RPC、時光機、聊天室、回報頻率；組上同意由 D 修）
-- 1. 紅色事件也可以投票結束（「我們自己解決了」）：mutate_week3_event 的 start_end／vote_end 開放紅色，
--    票記在 version 1（橘色是 0），轉紅色時清掉橘色的結束投票（D 的 lib/events/machine.ts turnRed）
-- 2. events.adopted_at：方案過半採用的時間（聊天室裡顯示「選了哪個方案」的位置要用）
-- 3. 時光機 +1／+2 天的 23505：回報提醒 dedupe_key 分兩步改（見 week2_time_travel 裡的說明）；也推 adopted_at
-- 4. 聊天室可以隨時開關 AI 讀取：拿掉「事件聊天室一定要開 AI 讀取」的限制（API：PATCH /api/projects/[pid]/channels/[cid]）
-- 5. 回報日那天 23:59 前回報就好：回報時間一律 23:59（trigger 蓋掉任何寫入的值；原本的任務也改成 23:59）
-- 6. 分工生效時沒設定回報頻率 → 直接套用建議頻率（與 lib/rules/suggest-frequency.ts 一致）；
--    24 小時內可以改，之後鎖住（鎖在 PUT /api/tasks/[tid]/frequency 檢查）
-- 不改舊的 migration 檔。

-- 2
alter table public.events add column adopted_at timestamptz;
update public.events set adopted_at = coalesce(red_at, started_at) where adopted_proposal_id is not null;
alter table public.events add constraint events_adopted_at_check
  check ((adopted_proposal_id is null) = (adopted_at is null));

-- 1：結束投票橘色記在 version 0、紅色記在 version 1
alter table public.event_votes drop constraint event_votes_check;
alter table public.event_votes add constraint event_votes_check
  check ((vote_type = 'end' and version in (0, 1) and choice in ('yes','no'))
      or (vote_type = 'proposal' and version > 0));
create or replace function public.mutate_week3_event(p_event_id uuid,p_member_id uuid,p_action text,p_choice text,p_version integer)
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
    -- 橘色：有人協調之後才能發起結束投票。紅色（12/13）：任何人都可以發起「我們自己解決了」的結束投票，
    -- 方案已經過半採用就不行（等分工草稿送出）。紅色的票記在 version 1，不會算到橘色時的票。
    if e.red_at is null and e.coordinator_id is null then raise exception 'EVENT_WRONG_STAGE'; end if;
    if e.red_at is not null and e.adopted_proposal_id is not null then raise exception 'VOTE_ALREADY_FINALIZED'; end if;
    if p_action='start_end' then
      if e.end_vote_started_at is not null then raise exception 'END_VOTE_ALREADY_STARTED'; end if;
      update public.events set end_vote_started_at=v_now,end_vote_started_by=p_member_id where id=e.id;
      p_choice := 'yes';
    elsif e.end_vote_started_at is null then raise exception 'END_VOTE_NOT_STARTED'; end if;
    if p_choice is null or p_choice not in ('yes','no') then raise exception 'VOTE_INVALID'; end if;
    insert into public.event_votes(event_id,project_id,member_id,vote_type,version,choice,created_at,updated_at)
      values(e.id,e.project_id,p_member_id,'end',case when e.red_at is null then 0 else 1 end,p_choice,v_now,v_now)
      on conflict(event_id,member_id,vote_type,version) do update set choice=excluded.choice,updated_at=excluded.updated_at;
    select count(*) into votes from public.event_votes v join public.members m on m.id=v.member_id and m.project_id=e.project_id
      where v.event_id=e.id and v.vote_type='end' and v.version=(case when e.red_at is null then 0 else 1 end) and v.choice='yes';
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
    if votes>=needed then update public.events set adopted_proposal_id=p_choice,adopted_at=v_now where id=e.id; end if;
  else raise exception 'EVENT_ACTION_INVALID'; end if;
  select * into e from public.events where id=p_event_id;
  return to_jsonb(e);
end; $$;

-- 3
create or replace function public.week2_time_travel(p_project_id uuid, p_member_id uuid, p_minutes integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_project public.projects%rowtype;
  v_shift interval;
  v_days integer;
  v_total integer;
  v_checkin record;
begin
  select * into v_project from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  if not v_project.is_test then raise exception 'NOT_TEST_PROJECT'; end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 7 * 1440 then raise exception 'INVALID_MINUTES'; end if;

  v_shift := make_interval(mins => p_minutes);
  v_total := v_project.time_shift_minutes + p_minutes;
  v_days := v_total / 1440 - v_project.time_shift_minutes / 1440;

  -- 時間點
  update public.tasks set
    report_anchor_at = report_anchor_at - v_shift,
    created_at = created_at - v_shift
  where project_id = p_project_id;
  -- 12/13：unique(task_id, period) 也是逐列檢查；往前推時從最早的期次開始改，前一期已經移走才不會撞到
  for v_checkin in
    select id from public.checkins where project_id = p_project_id order by period nulls first, created_at
  loop
    update public.checkins set created_at = created_at - v_shift, period = period - v_shift
      where id = v_checkin.id;
  end loop;
  update public.checkin_review_jobs j set
    created_at = j.created_at - v_shift,
    processed_at = j.processed_at - v_shift
  from public.checkins c where c.id = j.checkin_id and c.project_id = p_project_id;
  update public.reviews set
    created_at = created_at - v_shift,
    reviewed_at = reviewed_at - v_shift,
    recheck_due_at = recheck_due_at - v_shift
  where project_id = p_project_id;
  update public.notifications set created_at = created_at - v_shift, read_at = read_at - v_shift
    where project_id = p_project_id;
  -- 回報提醒的去重複 key 含期次時間（report_due:<task>:<ISO>），要跟著期次一起移，否則同一期會再提醒一次
  -- 12/13 修正：一次改完會在中途撞到別的期次還沒改的 key（每天回報、快轉 1 天時，第 2 期的新 key = 第 1 期的舊 key），
  -- unique(member_id, dedupe_key) 是逐列檢查 → 23505。先改成暫時的 key（前面加 '~'，不會跟任何現有 key 一樣），再去掉前綴。
  update public.notifications set dedupe_key = '~' ||
      substring(dedupe_key from '^(report_(?:due|overdue):[0-9a-f-]{36}:)')
      || to_char((substring(dedupe_key from ':([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z)$')::timestamptz - v_shift)
        at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    where project_id = p_project_id
      and dedupe_key ~ '^report_(due|overdue):[0-9a-f-]{36}:[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$';
  update public.notifications set dedupe_key = substring(dedupe_key from 2)
    where project_id = p_project_id and dedupe_key ~ '^~report_(due|overdue):';
  update public.messages set created_at = created_at - v_shift where project_id = p_project_id;

  -- Week 3（D）：事件、投票、求助、貢獻的時間也一起往前推，倒數（橘轉紅、紅轉寄信、求助 24 小時）才會前進。
  -- 不動寄信 outbox 的 lease／重試時間（C：要保持寄信服務的 idempotency 用真實時間）。
  update public.events set
    started_at = started_at - v_shift,
    red_at = red_at - v_shift,
    resolved_at = resolved_at - v_shift,
    emailed_at = emailed_at - v_shift,
    end_vote_started_at = end_vote_started_at - v_shift,
    adopted_at = adopted_at - v_shift
  where project_id = p_project_id;
  update public.event_votes set created_at = created_at - v_shift, updated_at = updated_at - v_shift
    where project_id = p_project_id;
  update public.help_request_groups set asked_at = asked_at - v_shift, closed_at = closed_at - v_shift
    where project_id = p_project_id;
  update public.help_requests set responded_at = responded_at - v_shift where project_id = p_project_id;
  update public.contributions set created_at = created_at - v_shift where project_id = p_project_id;
  -- 期末貢獻表確認（本檔第 9 段的表）：「整理到哪」要跟訊息一起移，不然快轉前的新討論會被當成已整理
  update public.contribution_reviews set
    drafted_until = drafted_until - v_shift,
    drafted_at = drafted_at - v_shift,
    confirmed_at = confirmed_at - v_shift,
    opened_at = opened_at - v_shift
  where project_id = p_project_id;
  -- 事件通知的去重複 key 不含時間（event_red:<id>），不用改

  -- 日期：累計每滿 24 小時往前一天
  if v_days > 0 then
    update public.projects set final_deadline = final_deadline - v_days where id = p_project_id;
    update public.milestones set start_date = start_date - v_days, end_date = end_date - v_days
      where project_id = p_project_id;
    update public.tasks set deadline = deadline - v_days where project_id = p_project_id;
    update public.division_drafts d set tasks = (
      select coalesce(jsonb_agg(
        case when t ? 'deadline' and jsonb_typeof(t->'deadline') = 'string'
          then jsonb_set(t, '{deadline}', to_jsonb(((t->>'deadline')::date - v_days)::text))
          else t end
        order by ord), '[]'::jsonb)
      from jsonb_array_elements(d.tasks) with ordinality as e(t, ord))
    where d.project_id = p_project_id and d.status in ('draft', 'active');
  end if;

  update public.projects set time_shift_minutes = v_total where id = p_project_id;
  return jsonb_build_object('timeShiftMinutes', v_total, 'shiftedDays', v_days);
end;
$$;

-- 4
alter table public.channels drop constraint channels_event_public_check;
alter table public.channels add constraint channels_event_public_check
  check (event_id is null or (not is_private and not is_default));

-- 5
create function public.week3_report_end_of_day()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.report_time := time '23:59';
  return new;
end; $$;
-- 原本的任務改成 23:59：每一期的截止時間 = 日期 + report_time，整個往後移同樣的時間差。
-- 已經填過的期次（checkins.period）、回報提醒的 dedupe_key 也一起移，不然會被當成沒回報；
-- 改的時候先停掉 week2_task_report_anchor，不然改 report_time 會把排程起點重設成現在。
create temp table week3_report_time_shift as
  select id as task_id, time '23:59' - report_time as delta
  from public.tasks where report_time <> time '23:59';
update public.checkins c set period = c.period + s.delta
  from week3_report_time_shift s
  where c.task_id = s.task_id and c.kind = 'routine' and c.period is not null;
update public.notifications n set dedupe_key = '~' ||
    substring(n.dedupe_key from '^(report_(?:due|overdue):[0-9a-f-]{36}:)')
    || to_char((substring(n.dedupe_key from ':([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z)$')::timestamptz + s.delta)
      at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  from week3_report_time_shift s
  where n.dedupe_key ~ '^report_(due|overdue):[0-9a-f-]{36}:[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$'
    and substring(n.dedupe_key from '^report_(?:due|overdue):([0-9a-f-]{36}):') = s.task_id::text;
update public.notifications set dedupe_key = substring(dedupe_key from 2)
  where dedupe_key ~ '^~report_(due|overdue):';
alter table public.tasks disable trigger week2_task_report_anchor;
update public.tasks t set report_time = time '23:59'
  from week3_report_time_shift s where t.id = s.task_id;
alter table public.tasks enable trigger week2_task_report_anchor;
drop table week3_report_time_shift;

alter table public.tasks alter column report_time set default '23:59';
create trigger week3_report_end_of_day before insert or update of report_time on public.tasks
for each row execute function public.week3_report_end_of_day();

-- 6：天數 = 截止日 − 今天（台北，專題時間）；≤ 7 天每 1 天、≤ 21 天每 3 天、更長或沒有截止日每 7 天
create function public.week3_suggest_frequency()
returns trigger language plpgsql set search_path = '' as $$
declare v_days integer;
begin
  if new.report_every_days is null then
    if new.deadline is null then
      new.report_every_days := 7;
    else
      -- 「今天」用專題時間（時光機快轉過的專題往後算）
      select new.deadline - ((clock_timestamp() + make_interval(mins => coalesce(p.time_shift_minutes, 0)))
          at time zone 'Asia/Taipei')::date
        into v_days from public.projects p where p.id = new.project_id;
      v_days := coalesce(v_days, 0);
      new.report_every_days := case when v_days <= 7 then 1 when v_days <= 21 then 3 else 7 end;
    end if;
    -- 跟設定頻率一樣記下排程起點（week2_task_report_anchor 先跑，那時頻率還是 null）
    new.report_anchor_at := coalesce(new.report_anchor_at, clock_timestamp());
  end if;
  return new;
end; $$;
create trigger week3_suggest_frequency before insert on public.tasks
for each row execute function public.week3_suggest_frequency();

revoke all on function public.week3_report_end_of_day(), public.week3_suggest_frequency() from public, anon, authenticated;

-- 7. 事件結束後聊天室照樣可以聊天、整理成分工（12/13 組上決議）：拿掉「事件結束就唯讀」的 trigger
drop trigger week3_guard_event_message on public.messages;
drop function public.week3_guard_event_message();

-- 8. 測試專題也真的寄信給助教（12/13 組上決議：demo 時要看到信真的寄到；信件主旨加「（測試專題）」）
--    不再有模擬模式：沒有助教信箱、沒設定寄件人或網址 → not_configured（跟正式專題一樣，記在 log 要人處理）。
--    還沒寄出的模擬工作刪掉，下次排程用真的寄件設定重建；已寄出（模擬）的保留當紀錄。
delete from public.week3_ta_email_jobs where simulated and state <> 'sent';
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
    reason_label:=case e.reason when 'disputed' then '重新回報後仍有疑問' when 'missed' then '未在期限內重新回報' when 'report_missed' then '未補回報' when 'deadline_passed' then '任務截止日已過' when 'check_missed' then '未完成截止前檢查' when 'help_unanswered' then '求助未獲接受' else '需要協調' end;
    insert into public.week3_ta_email_jobs(event_id,payload,simulated,first_attempt_at,next_attempt_at)
    values(e.id,jsonb_build_object('from',p_sender,'to',to_jsonb(p.ta_emails),'subject','[G4] 專題協調事件通知'||case when p.is_test then '（測試專題）' else '' end,
      'text',concat('助教您好：',chr(10),'專題：',p.title,chr(10),'任務：',t_title,chr(10),'原因：',reason_label,chr(10),'紅色事件已逾期，尚未完成處理。',chr(10),'事件連結：',rtrim(p_site_url,'/'),'/p/',p.id,'/events/',e.id)),false,v_now,v_now)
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

-- 9. 期末貢獻表確認（12/13 組上需求）：專題截止日到了 → 開「貢獻表確認」聊天室、通知全組；
--    大家在聊天室討論，按「AI 依討論更新貢獻表」產生新的一版草稿（E 的 summarizeContributions），過半確認才算數。
--    排程與 API：lib/contrib/review.ts、/api/projects/[pid]/contribution-review。只有 service_role 能寫。
create table public.contribution_reviews (
  project_id uuid primary key references public.projects(id) on delete cascade,
  channel_id uuid not null,
  -- 0 = 還沒有草稿；每次 AI 更新加一，確認票跟著版本走（新版本要重新確認）
  version integer not null default 0 check (version >= 0),
  draft jsonb check (draft is null or jsonb_typeof(draft) = 'array'),
  -- 草稿整理到哪個時間的訊息（下一次只看之後的新討論）
  drafted_until timestamptz,
  drafted_by uuid,
  drafted_at timestamptz,
  confirmed jsonb check (confirmed is null or jsonb_typeof(confirmed) = 'array'),
  confirmed_version integer,
  confirmed_at timestamptz,
  opened_at timestamptz not null default clock_timestamp(),
  constraint contribution_reviews_channel_fkey foreign key (channel_id, project_id)
    references public.channels(id, project_id) on delete cascade,
  check ((version = 0) = (draft is null)),
  check ((confirmed is null) = (confirmed_version is null) and (confirmed is null) = (confirmed_at is null)),
  check (confirmed_version is null or confirmed_version between 1 and version)
);
create unique index contribution_reviews_channel_idx on public.contribution_reviews(channel_id);
create table public.contribution_review_votes (
  project_id uuid not null references public.contribution_reviews(project_id) on delete cascade,
  member_id uuid not null,
  version integer not null check (version >= 1),
  created_at timestamptz not null default clock_timestamp(),
  primary key (project_id, member_id, version),
  constraint contribution_review_votes_member_fkey foreign key (member_id, project_id)
    references public.members(id, project_id) on delete cascade
);
alter table public.contribution_reviews enable row level security;
alter table public.contribution_review_votes enable row level security;
revoke all on table public.contribution_reviews, public.contribution_review_votes from anon, authenticated;
grant select on table public.contribution_reviews, public.contribution_review_votes to authenticated;
grant select, insert, update, delete on table public.contribution_reviews, public.contribution_review_votes to service_role;
create policy contribution_reviews_read on public.contribution_reviews for select to authenticated
  using (public.is_member(project_id));
create policy contribution_review_votes_read on public.contribution_review_votes for select to authenticated
  using (public.is_member(project_id));
alter publication supabase_realtime add table public.contribution_reviews, public.contribution_review_votes;

-- 開始確認：建立聊天室（公開、開 AI 讀取）與確認紀錄；已經開過就回傳原本的聊天室
create function public.open_week3_contribution_review(p_project_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare r public.contribution_reviews%rowtype; cid uuid;
begin
  perform 1 from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  select * into r from public.contribution_reviews where project_id = p_project_id;
  if found then return jsonb_build_object('opened', false, 'channelId', r.channel_id); end if;
  insert into public.channels(project_id, name, allow_ai, created_by)
    values (p_project_id, '貢獻表確認', true, null) returning id into cid;
  insert into public.contribution_reviews(project_id, channel_id) values (p_project_id, cid);
  return jsonb_build_object('opened', true, 'channelId', cid);
end; $$;

-- 存一版新的草稿（p_expected_version 不是目前版本 = 有人剛更新過 → STALE）
create function public.save_week3_contribution_draft(
  p_project_id uuid, p_member_id uuid, p_expected_version integer, p_draft jsonb, p_until timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare r public.contribution_reviews%rowtype;
begin
  perform 1 from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER'; end if;
  select * into r from public.contribution_reviews where project_id = p_project_id for update;
  if not found then raise exception 'CONTRIB_REVIEW_NOT_OPEN'; end if;
  if r.version is distinct from p_expected_version then raise exception 'STALE_CONTRIB_VERSION'; end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'array' or jsonb_array_length(p_draft) = 0 then
    raise exception 'CONTRIB_DRAFT_INVALID'; end if;
  update public.contribution_reviews set version = version + 1, draft = p_draft,
    drafted_until = coalesce(p_until, drafted_until), drafted_by = p_member_id, drafted_at = clock_timestamp()
    where project_id = p_project_id returning * into r;
  return to_jsonb(r);
end; $$;

-- 確認目前這一版；過半（與事件投票相同：組員數 / 2 + 1）就成為正式的貢獻表
create function public.confirm_week3_contribution_review(p_project_id uuid, p_member_id uuid, p_version integer)
returns jsonb language plpgsql set search_path = '' as $$
declare r public.contribution_reviews%rowtype; needed integer; votes integer;
begin
  perform 1 from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER'; end if;
  select * into r from public.contribution_reviews where project_id = p_project_id for update;
  if not found then raise exception 'CONTRIB_REVIEW_NOT_OPEN'; end if;
  if r.version = 0 or r.version is distinct from p_version then raise exception 'STALE_CONTRIB_VERSION'; end if;
  if r.confirmed_version = r.version then raise exception 'CONTRIB_ALREADY_CONFIRMED'; end if;
  insert into public.contribution_review_votes(project_id, member_id, version)
    values (p_project_id, p_member_id, p_version) on conflict do nothing;
  select count(*)::integer / 2 + 1 into needed from public.members where project_id = p_project_id;
  select count(*) into votes from public.contribution_review_votes v
    join public.members m on m.id = v.member_id and m.project_id = p_project_id
    where v.project_id = p_project_id and v.version = p_version;
  if votes >= needed then
    update public.contribution_reviews set confirmed = draft, confirmed_version = version,
      confirmed_at = clock_timestamp() where project_id = p_project_id returning * into r;
  end if;
  return to_jsonb(r);
end; $$;

revoke all on function public.open_week3_contribution_review(uuid),
  public.save_week3_contribution_draft(uuid, uuid, integer, jsonb, timestamptz),
  public.confirm_week3_contribution_review(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.open_week3_contribution_review(uuid),
  public.save_week3_contribution_draft(uuid, uuid, integer, jsonb, timestamptz),
  public.confirm_week3_contribution_review(uuid, uuid, integer) to service_role;
