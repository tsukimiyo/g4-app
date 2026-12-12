-- owner: D | Week 3 時光機也快轉事件、投票、求助、貢獻（spec-changes #44、#45）
-- 取代 20261209090000 的 week2_time_travel（同樣的參數）：原本的內容不變，只在日期之前多推這幾張表的時間。
-- 不改資料表、不刪東西。

create or replace function public.week2_time_travel(p_project_id uuid, p_member_id uuid, p_minutes integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_project public.projects%rowtype;
  v_shift interval;
  v_days integer;
  v_total integer;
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
  update public.checkins set created_at = created_at - v_shift, period = period - v_shift
    where project_id = p_project_id;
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
  update public.notifications set dedupe_key =
      substring(dedupe_key from '^(report_(?:due|overdue):[0-9a-f-]{36}:)')
      || to_char((substring(dedupe_key from ':([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z)$')::timestamptz - v_shift)
        at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    where project_id = p_project_id
      and dedupe_key ~ '^report_(due|overdue):[0-9a-f-]{36}:[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$';
  update public.messages set created_at = created_at - v_shift where project_id = p_project_id;

  -- Week 3（D）：事件、投票、求助、貢獻的時間也一起往前推，倒數（橘轉紅、紅轉寄信、求助 24 小時）才會前進。
  -- 不動寄信 outbox 的 lease／重試時間（C：要保持寄信服務的 idempotency 用真實時間）。
  update public.events set
    started_at = started_at - v_shift,
    red_at = red_at - v_shift,
    resolved_at = resolved_at - v_shift,
    emailed_at = emailed_at - v_shift,
    end_vote_started_at = end_vote_started_at - v_shift
  where project_id = p_project_id;
  update public.event_votes set created_at = created_at - v_shift, updated_at = updated_at - v_shift
    where project_id = p_project_id;
  update public.help_request_groups set asked_at = asked_at - v_shift, closed_at = closed_at - v_shift
    where project_id = p_project_id;
  update public.help_requests set responded_at = responded_at - v_shift where project_id = p_project_id;
  update public.contributions set created_at = created_at - v_shift where project_id = p_project_id;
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
