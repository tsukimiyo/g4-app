-- owner: D | 截止前檢查改用里程碑總日數（12/15 組上決議）
-- 規則與 lib/rules/report-schedule.ts 的 deadlineCheckAt() 一致，改一邊要改另一邊：
-- - 截止日前 N 天的回報時間多一期；N = 里程碑總日數（開始日到結束日，含頭尾）÷ 4 取整數，最少 1 天
--   （之前是任務期間的 1/4、最多 3 天）。沒有里程碑的任務用任務期間（生效日到截止日）
-- - 其他不變：前 24 小時內已有一期一般回報就用那一期；排在回報頻率設定之前就不加
-- 時光機會把里程碑的開始日、結束日一起往前推，總日數不變。
-- 只取代函式（同樣的參數），week2_routine_period 與截止前檢查的說明必填 trigger 會直接用新規則。

create or replace function public.week3_deadline_check_at(p_task_id uuid)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_task public.tasks%rowtype;
  v_shift_min integer;
  v_shift interval;
  v_deadline date;
  v_start date;
  v_total integer;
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

  select m.end_date - m.start_date + 1 into v_total
    from public.milestones m where m.id = v_task.milestone_id;
  if v_total is null then
    v_start := ((v_task.created_at + v_shift) at time zone 'Asia/Taipei')::date;
    v_total := v_deadline - v_start;
  end if;
  v_days := greatest(1, floor(v_total / 4.0)::integer);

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
