-- owner: D | 時光機（測試用）：只有「測試專題」可以快轉時間（12/8 組上決議）
--
-- 做法：不改時鐘，而是把這個專題跟時間有關的紀錄往前推 N 分鐘（效果＝真的過了 N 分鐘）。
-- 程式照常用真實時間，所以逾期、倒數、需要協調都會照實出現；只能往前，不能倒轉。
--
-- 例外：例行回報的期次對齊「每天幾點」（report_time），單純把起算點往前推不會讓期次跟著前進，
-- 所以另外記下累計快轉的分鐘數（projects.time_shift_minutes），排程計算時把它加回去
-- （lib/rules/report-schedule.ts 的 firstDueAt 與下面的 week2_routine_period 一致）。
--
-- 日期欄位（截止日、Milestone 起訖、最終截止）以天為單位：累計每滿 24 小時往前一天。
-- 不動的：編輯權、邀請連結的期限、各種 updated_at（並行修改檢查用）。

-- ---------- 1. 欄位 ----------
alter table public.projects
  add column is_test boolean not null default false,
  add column time_shift_minutes integer not null default 0 check (time_shift_minutes >= 0);

comment on column public.projects.is_test is '測試專題：可以使用時光機。只在建立時設定，之後沒有 API 可以修改';
comment on column public.projects.time_shift_minutes is '時光機累計快轉的分鐘數（只有測試專題會 > 0）';

-- ---------- 2. 例行回報期次：加回累計快轉 ----------
create or replace function public.week2_routine_period(p_task_id uuid, p_at timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_task public.tasks%rowtype;
  v_shift interval;
  v_first timestamptz;
  v_step interval;
  v_last timestamptz;
  v_next timestamptz;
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
    if not exists (select 1 from public.checkins
      where task_id = p_task_id and kind = 'routine' and period = v_last) then
      return v_last;
    end if;
  end if;
  if exists (select 1 from public.checkins
    where task_id = p_task_id and kind = 'routine' and period = v_next) then
    raise exception 'ROUTINE_ALREADY_REPORTED';
  end if;
  return v_next;
end;
$$;

-- ---------- 3. 快轉 ----------
create function public.week2_time_travel(p_project_id uuid, p_member_id uuid, p_minutes integer)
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
