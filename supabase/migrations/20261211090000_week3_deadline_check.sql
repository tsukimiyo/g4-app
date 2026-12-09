-- owner: D | Week 3 截止前檢查（spec-changes #44）
-- 規則與 lib/rules/report-schedule.ts 的 deadlineCheckAt() 一致，改一邊要改另一邊：
-- - 截止日前 N 天的回報時間多一期；N = 任務期間（生效日到截止日）的 1/4，最少 1 天、最多 3 天
-- - 那個時間點往前 24 小時內已經有一期一般回報 → 不另外加，那一期就是截止前檢查
-- - 排在回報頻率設定之前（或剛好同時）就不加
-- - 這一期的第一筆回報一定要寫近況說明（CHECK_NOTE_REQUIRED）；同一期之後的補充回報不用
-- 時光機：時間點已被往前推 time_shift_minutes、日期往前推了滿幾天，先還原成原本的日期再算。
-- 只取代函式（同樣的參數），不改資料表、不刪東西。

-- ---------- 1. 截止前檢查的期次 ----------
create function public.week3_deadline_check_at(p_task_id uuid)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_task public.tasks%rowtype;
  v_shift_min integer;
  v_shift interval;
  v_deadline date;
  v_start date;
  v_days integer;
  v_check timestamptz;
  v_first timestamptz;
  v_step interval;
  v_regular timestamptz;
begin
  select * into v_task from public.tasks where id = p_task_id;
  if not found or v_task.report_every_days is null or v_task.deadline is null then return null; end if;
  select time_shift_minutes into v_shift_min from public.projects where id = v_task.project_id;
  v_shift := make_interval(mins => v_shift_min);
  v_deadline := v_task.deadline + v_shift_min / 1440;
  v_start := ((v_task.created_at + v_shift) at time zone 'Asia/Taipei')::date;
  v_days := least(3, greatest(1, floor((v_deadline - v_start) / 4.0)::integer));
  v_check := ((v_deadline - v_days) + v_task.report_time) at time zone 'Asia/Taipei' - v_shift;
  if v_check <= coalesce(v_task.report_anchor_at, v_task.created_at) then return null; end if;

  v_step := v_task.report_every_days * interval '1 day';
  v_first := ((((coalesce(v_task.report_anchor_at, v_task.created_at) + v_shift) at time zone 'Asia/Taipei')::date
    + v_task.report_every_days) + v_task.report_time) at time zone 'Asia/Taipei' - v_shift;
  if v_check >= v_first then
    v_regular := v_first + floor(extract(epoch from (v_check - v_first)) / extract(epoch from v_step)) * v_step;
    if v_check - v_regular <= interval '1 day' then return v_regular; end if;
  end if;
  return v_check;
end;
$$;
revoke all on function public.week3_deadline_check_at(uuid) from public, anon, authenticated;
grant execute on function public.week3_deadline_check_at(uuid) to service_role;

-- ---------- 2. 回報屬於哪一期：時間表多了截止前檢查 ----------
-- 最近一個已過的期次還沒人回報 → 補那一期；否則算下一期（與 routinePeriod() 一致）
create or replace function public.week2_routine_period(p_task_id uuid, p_at timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_task public.tasks%rowtype;
  v_shift interval;
  v_first timestamptz;
  v_step interval;
  v_last timestamptz;
  v_next timestamptz;
  v_check timestamptz;
begin
  select * into v_task from public.tasks where id = p_task_id;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  if v_task.report_every_days is null then return null; end if;
  select make_interval(mins => time_shift_minutes) into v_shift
    from public.projects where id = v_task.project_id;
  v_step := v_task.report_every_days * interval '1 day';
  v_first := ((((coalesce(v_task.report_anchor_at, v_task.created_at) + v_shift) at time zone 'Asia/Taipei')::date
    + v_task.report_every_days) + v_task.report_time) at time zone 'Asia/Taipei' - v_shift;
  if p_at < v_first then
    v_next := v_first;
  else
    v_last := v_first + floor(extract(epoch from (p_at - v_first)) / extract(epoch from v_step)) * v_step;
    v_next := v_last + v_step;
  end if;
  v_check := public.week3_deadline_check_at(p_task_id);
  if v_check is not null then
    if v_check <= p_at and (v_last is null or v_check > v_last) then v_last := v_check;
    elsif v_check > p_at and v_check < v_next then v_next := v_check;
    end if;
  end if;
  if v_last is not null and not exists (select 1 from public.checkins
    where task_id = p_task_id and kind = 'routine' and period = v_last) then
    return v_last;
  end if;
  return v_next;
end;
$$;

-- ---------- 3. 截止前檢查的回報要寫近況說明 ----------
-- 在 C 的 submit_week2_checkin 裡觸發（note 已經去掉前後空白，空字串是 null）
create or replace function public.week2_set_routine_period()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind = 'routine' and new.period is null then
    new.period := public.week2_routine_period(new.task_id, new.created_at);
    if new.note is null and new.period = public.week3_deadline_check_at(new.task_id)
      and not exists (select 1 from public.checkins
        where task_id = new.task_id and kind = 'routine' and period = new.period) then
      raise exception 'CHECK_NOTE_REQUIRED';
    end if;
  end if;
  return new;
end;
$$;
