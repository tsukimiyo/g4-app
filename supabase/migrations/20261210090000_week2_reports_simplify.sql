-- owner: D | 回報與匿名檢查簡化（12/9 組上回饋）
--
-- 1. 匿名檢查改成「回報送出後，馬上從其他組員隨機抽一位來檢查這筆回報」。
--    原本是「送出回報的人去檢查別人的回報」，一筆回報要等下一個人也回報才會被檢查，
--    只有一個人回報時永遠不會分出去。新做法的 reviews 列不再需要 trigger_checkin_id
--    （它被限定成檢查人自己的回報），所以放寬這兩條限制；舊資料不受影響。
-- 2. 不分例行／自由回報：每次回報都算進目前這一期，同一期可以回報很多次，
--    不再出現「這一期和下一期都回報過了」的錯誤，也不會跳到下一期。

-- ---------- 1. 匿名檢查：允許沒有 trigger 的分配 ----------
alter table public.reviews drop constraint if exists reviews_trigger_fkey;
do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'public.reviews'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%trigger_checkin_id IS NOT NULL%'
  loop
    execute format('alter table public.reviews drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.reviews add constraint reviews_manual_no_trigger_check
  check (kind = 'assigned' or trigger_checkin_id is null);

-- ---------- 2. 同一期可以回報很多次 ----------
drop index if exists public.checkins_routine_period_idx;

-- 期次：最近一期已過截止還沒人回報 → 補那一期（遲交）；否則算下一期。不再因為「已經回報過」而拒絕。
-- 與 lib/rules/report-schedule.ts 的 routinePeriod 一致（包含時光機的 time_shift_minutes）。
create or replace function public.week2_routine_period(p_task_id uuid, p_at timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_task public.tasks%rowtype;
  v_shift interval;
  v_first timestamptz;
  v_step interval;
  v_last timestamptz;
begin
  select * into v_task from public.tasks where id = p_task_id;
  if not found then raise exception 'TASK_NOT_FOUND'; end if;
  if v_task.report_every_days is null then return null; end if;
  select make_interval(mins => time_shift_minutes) into v_shift
    from public.projects where id = v_task.project_id;
  v_step := v_task.report_every_days * interval '1 day';
  v_first := ((((coalesce(v_task.report_anchor_at, v_task.created_at) + v_shift) at time zone 'Asia/Taipei')::date
    + v_task.report_every_days) + v_task.report_time) at time zone 'Asia/Taipei' - v_shift;
  if p_at < v_first then return v_first; end if;
  v_last := v_first + floor(extract(epoch from (p_at - v_first)) / extract(epoch from v_step)) * v_step;
  if not exists (select 1 from public.checkins
    where task_id = p_task_id and kind = 'routine' and period = v_last) then
    return v_last;
  end if;
  return v_last + v_step;
end;
$$;
