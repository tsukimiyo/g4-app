-- 12/19 組上決議：期末貢獻表與互評（spec-changes #47）。owner：D
-- 1. 貢獻表投票分「同意／拒絕」，同意過半就定案，定案後不能再改；畫面只顯示人數，不顯示誰投了什麼
-- 2. 專題截止日起 3 天內：貢獻表定案＋全員交互評 → 寄給助教；3 天到了還沒完成 → 照現況寄出
--    （貢獻表用最新一版草稿，沒有就用系統整理的清單；沒交互評的人標示「沒在時間內完成互評」）
-- 3. 互評：每人對每位組員（含自己）0–10 分必填、評語選填；前端完全讀不到（不能互看），只出現在寄給助教的附件
-- 寄信與定案在 lib/contrib/final-review.ts（排程、時光機、投票、交互評之後都會檢查一次）

-- 1
alter table public.contribution_review_votes
  add column choice text not null default 'accept' check (choice in ('accept', 'reject')),
  add column updated_at timestamptz not null default clock_timestamp();

-- 2
alter table public.contribution_reviews
  add column closed_at timestamptz,
  add column final jsonb check (final is null or jsonb_typeof(final) = 'array'),
  add column final_kind text check (final_kind in ('confirmed', 'timeout')),
  add column ta_email text check (ta_email in ('sent', 'failed', 'no_ta', 'not_configured')),
  add constraint contribution_reviews_closed_check
    check ((closed_at is null) = (final_kind is null) and (closed_at is null) = (final is null));

-- 3
create table public.peer_reviews (
  project_id uuid not null references public.projects(id) on delete cascade,
  reviewer_id uuid not null,
  reviewee_id uuid not null,
  score integer not null check (score between 0 and 10),
  comment text check (comment is null or char_length(comment) <= 500),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (project_id, reviewer_id, reviewee_id),
  constraint peer_reviews_reviewer_fkey foreign key (reviewer_id, project_id)
    references public.members(id, project_id) on delete cascade,
  constraint peer_reviews_reviewee_fkey foreign key (reviewee_id, project_id)
    references public.members(id, project_id) on delete cascade
);
-- 不開任何 policy：組員（authenticated）讀不到也寫不到，只有 API（service_role）能存取
alter table public.peer_reviews enable row level security;
revoke all on table public.peer_reviews from anon, authenticated;
grant select, insert, update, delete on table public.peer_reviews to service_role;

-- 存草稿：定案或已寄出後不能再改（取代 20261214090000 第 9 段）
create or replace function public.save_week3_contribution_draft(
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
  if r.closed_at is not null then raise exception 'CONTRIB_REVIEW_CLOSED'; end if;
  if r.confirmed is not null then raise exception 'CONTRIB_ALREADY_CONFIRMED'; end if;
  if r.version is distinct from p_expected_version then raise exception 'STALE_CONTRIB_VERSION'; end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'array' or jsonb_array_length(p_draft) = 0 then
    raise exception 'CONTRIB_DRAFT_INVALID'; end if;
  update public.contribution_reviews set version = version + 1, draft = p_draft,
    drafted_until = coalesce(p_until, drafted_until), drafted_by = p_member_id, drafted_at = clock_timestamp()
    where project_id = p_project_id returning * into r;
  return to_jsonb(r);
end; $$;

-- 投票：同意／拒絕，可以改票；同意過半（組員數 / 2 + 1）就定案
create function public.vote_week3_contribution_review(
  p_project_id uuid, p_member_id uuid, p_version integer, p_choice text)
returns jsonb language plpgsql set search_path = '' as $$
declare r public.contribution_reviews%rowtype; needed integer; accepts integer;
begin
  if p_choice is null or p_choice not in ('accept', 'reject') then raise exception 'INVALID_CHOICE'; end if;
  perform 1 from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  if not exists (select 1 from public.members where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER'; end if;
  select * into r from public.contribution_reviews where project_id = p_project_id for update;
  if not found then raise exception 'CONTRIB_REVIEW_NOT_OPEN'; end if;
  if r.closed_at is not null then raise exception 'CONTRIB_REVIEW_CLOSED'; end if;
  if r.confirmed is not null then raise exception 'CONTRIB_ALREADY_CONFIRMED'; end if;
  if r.version = 0 or r.version is distinct from p_version then raise exception 'STALE_CONTRIB_VERSION'; end if;
  insert into public.contribution_review_votes(project_id, member_id, version, choice)
    values (p_project_id, p_member_id, p_version, p_choice)
    on conflict (project_id, member_id, version)
    do update set choice = excluded.choice, updated_at = clock_timestamp();
  select count(*)::integer / 2 + 1 into needed from public.members where project_id = p_project_id;
  select count(*) into accepts from public.contribution_review_votes v
    join public.members m on m.id = v.member_id and m.project_id = p_project_id
    where v.project_id = p_project_id and v.version = p_version and v.choice = 'accept';
  if accepts >= needed then
    update public.contribution_reviews set confirmed = draft, confirmed_version = version,
      confirmed_at = clock_timestamp() where project_id = p_project_id returning * into r;
  end if;
  return to_jsonb(r);
end; $$;

-- 交互評：一次交整份（目前每位組員各一筆，含自己），截止前可以重交；寄出後不能再改
create function public.submit_peer_reviews(p_project_id uuid, p_reviewer_id uuid, p_items jsonb)
returns integer language plpgsql set search_path = '' as $$
declare r public.contribution_reviews%rowtype; n integer;
begin
  perform 1 from public.projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  if not exists (select 1 from public.members where id = p_reviewer_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER'; end if;
  select * into r from public.contribution_reviews where project_id = p_project_id;
  if not found then raise exception 'PEER_REVIEW_NOT_OPEN'; end if;
  if r.closed_at is not null then raise exception 'PEER_REVIEW_CLOSED'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'PEER_REVIEW_INVALID'; end if;
  -- 每位組員剛好一筆
  if (select count(*) from jsonb_array_elements(p_items)) <> (select count(*) from public.members where project_id = p_project_id)
    or (select count(distinct m.id) from jsonb_array_elements(p_items) e
        join public.members m on m.project_id = p_project_id and m.id::text = e->>'revieweeId')
       <> (select count(*) from public.members where project_id = p_project_id)
  then raise exception 'PEER_REVIEW_INCOMPLETE'; end if;
  delete from public.peer_reviews where project_id = p_project_id and reviewer_id = p_reviewer_id;
  insert into public.peer_reviews(project_id, reviewer_id, reviewee_id, score, comment)
    select p_project_id, p_reviewer_id, (e->>'revieweeId')::uuid, (e->>'score')::integer,
      nullif(btrim(e->>'comment'), '')
    from jsonb_array_elements(p_items) e;
  get diagnostics n = row_count;
  return n;
end; $$;

revoke all on function public.vote_week3_contribution_review(uuid, uuid, integer, text),
  public.submit_peer_reviews(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.vote_week3_contribution_review(uuid, uuid, integer, text),
  public.submit_peer_reviews(uuid, uuid, jsonb) to service_role;

-- 4. 時光機：closed_at、互評的時間也一起往前推（其他照 20261214090000 第 3 段）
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
    opened_at = opened_at - v_shift,
    closed_at = closed_at - v_shift
  where project_id = p_project_id;
  -- 12/19：期末互評（3 天期限從 opened_at 算，跟著一起移）
  update public.peer_reviews set created_at = created_at - v_shift, updated_at = updated_at - v_shift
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


revoke all on function public.week2_time_travel(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.week2_time_travel(uuid, uuid, integer) to service_role;
