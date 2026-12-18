// 例行回報的期次、下次回報時間與提醒。owner：D（W2）｜spec-changes #37
// 純函式（now 當參數傳入）。測試：tests/unit/report-schedule.test.ts
//
// 期次規則（與 migration week2_reports_reviews 的 week2_routine_period() 一致，改一邊要改另一邊）：
// - anchor = 最後一次設定回報頻率的時間（沒有紀錄就用任務建立時間），取台北日期 A
// - 第 k 期（k ≥ 1）的截止 = A + k × N 天的 reportTime（台北時間）
// - 例行回報屬於哪一期：最近一個已過的截止還沒人回報 → 補那一期（遲交）；否則算下一期（提早）
// - 共同負責的任務一期只要一個人回報
// - 12/13 組上決議：回報日那天 23:59 前回報就好（回報時間一律 23:59，不能自己設定，見 migration week3_demo_fixes）
// - 回報日當天 09:00 提醒「今天要回報」；隔天 09:00 還沒回報再私下提醒一次；已完工的任務不再排程
// - 隔天 23:59（截止 + 24 小時）還是沒有任何回報 → 需要協調（12/8 組上決議，12/13 從 26 小時改）
// - 測試專題用時光機快轉過（shiftMs）：起算點已被往前推，算台北日期時先加回去、結果再減掉，
//   期次才會跟著前進（每天幾點的對齊不變）。一般專題 shiftMs = 0
//
// 截止前檢查（Week 3，spec-changes #44；與 migration deadline_check_milestone_quarter 的 week3_deadline_check_at() 一致）：
// - 截止日前 N 天的回報時間多一期；N = 里程碑總日數（開始日到結束日，含頭尾）÷ 4 取整數，最少 1 天
//   （12/15 組上決議；之前是任務期間的 1/4、最多 3 天）。沒有里程碑的任務用任務期間（生效日到截止日）
// - 那個時間點往前 24 小時內已經有一期一般回報 → 不另外加，那一期就是截止前檢查
// - 排在回報頻率設定之前（或剛好同時）就不加
// - 這一期的第一筆回報一定要寫近況說明（noteRequired）；沒回報 12 小時（不是 24 小時）就變成需要協調

/** 台灣沒有日光節約，固定 UTC+8 */
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 提醒都在早上這個時間（台北）：回報日當天提醒、隔天私下提醒 */
export const REMINDER_TIME = "09:00";
/** 被提出疑問後要在幾天內重新回報 */
export const RECHECK_WINDOW_MS = 2 * DAY_MS;

export type ScheduleTask = {
  reportEveryDays: number | null;
  reportTime: string; // HH:MM
  anchorAt: string; // ISO timestamp
  progress: number;
  /** 時光機累計快轉（毫秒）；一般專題 0 */
  shiftMs?: number;
  /** 截止日（台北日期 YYYY-MM-DD，已被時光機往前推）；沒給 = 不排截止前檢查 */
  deadline?: string | null;
  /** 任務生效時間（tasks.created_at）；沒給 = 不排截止前檢查 */
  startAt?: string | null;
  /** 里程碑總日數（含頭尾）；沒有里程碑 = null，改用任務期間 */
  milestoneDays?: number | null;
};

/** 截止前檢查在截止日前幾天：總日數 ÷ 4 取整數，最少 1 天 */
export function deadlineCheckDays(totalDays: number): number {
  return Math.max(1, Math.floor(totalDays / 4));
}

/** 里程碑總日數（台北日期 YYYY-MM-DD，含頭尾）。時光機會把開始日、結束日一起往前推，天數不變 */
export function milestoneDays(startDate: string, endDate: string): number {
  return Math.round((taipeiAt(endDate, 0, "00:00") - taipeiAt(startDate, 0, "00:00")) / DAY_MS) + 1;
}

/** 截止前檢查沒回報，多久變成需要協調 */
export const CHECK_GRACE_MS = 12 * 60 * 60 * 1000;

/** 第 1 期截止時間（epoch ms） */
export function firstDueAt(
  anchorAt: string,
  everyDays: number,
  reportTime: string,
  shiftMs = 0,
): number {
  const local = new Date(Date.parse(anchorAt) + shiftMs + TAIPEI_OFFSET_MS);
  const [h, m] = reportTime.split(":").map(Number);
  return (
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + everyDays, h, m) -
    TAIPEI_OFFSET_MS -
    shiftMs
  );
}

/** 台北日期 YYYY-MM-DD 的 hh:mm 往後 plusDays 天（epoch ms） */
function taipeiAt(date: string, plusDays: number, hm: string): number {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, m] = hm.split(":").map(Number);
  return Date.UTC(y, mo - 1, d + plusDays, h, m) - TAIPEI_OFFSET_MS;
}

function taipeiDate(ms: number): string {
  return new Date(ms + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

/** 截止前檢查的期次（epoch ms）；不排 = null。可能剛好是某一期一般回報 */
export function deadlineCheckAt(task: ScheduleTask): number | null {
  if (task.reportEveryDays === null || !task.deadline || !task.startAt) return null;
  const shiftMs = task.shiftMs ?? 0;
  // 時光機：時間點往前推了 shiftMs、日期往前推了滿幾天，先還原成原本的日期再算
  const deadline = taipeiDate(taipeiAt(task.deadline, Math.floor(shiftMs / DAY_MS), "00:00"));
  const start = taipeiDate(Date.parse(task.startAt) + shiftMs);
  const span = Math.round((taipeiAt(deadline, 0, "00:00") - taipeiAt(start, 0, "00:00")) / DAY_MS);
  const n = deadlineCheckDays(task.milestoneDays ?? span);
  const check = taipeiAt(deadline, -n, task.reportTime) - shiftMs;
  if (check <= Date.parse(task.anchorAt)) return null;
  const first = firstDueAt(task.anchorAt, task.reportEveryDays, task.reportTime, shiftMs);
  if (check >= first) {
    const step = task.reportEveryDays * DAY_MS;
    const regular = first + Math.floor((check - first) / step) * step;
    if (check - regular <= DAY_MS) return regular;
  }
  return check;
}

/** now 之前（含）最近一期的截止（還沒到第 1 期 = null）與 now 之後的下一期截止（含截止前檢查） */
export function duesAround(
  task: ScheduleTask & { reportEveryDays: number },
  now: number,
): { last: number | null; next: number } {
  const first = firstDueAt(task.anchorAt, task.reportEveryDays, task.reportTime, task.shiftMs);
  const step = task.reportEveryDays * DAY_MS;
  let last: number | null = null;
  let next = first;
  if (now >= first) {
    last = first + Math.floor((now - first) / step) * step;
    next = last + step;
  }
  const check = deadlineCheckAt(task);
  if (check !== null) {
    if (check <= now && (last === null || check > last)) last = check;
    else if (check > now && check < next) next = check;
  }
  return { last, next };
}

/** t 之後（不含）的下一期 */
function dueAfter(task: ScheduleTask & { reportEveryDays: number }, t: number): number {
  return duesAround(task, t).next;
}

/**
 * 已經到期的所有期次（含截止前檢查），照時間排。12/19 組上決議：貢獻表的「完成回報 x／y」用這個算 y。
 * 算到 now、任務截止日當天的回報時間、endAt（完工時間）三者最早的那個為止。
 */
export function duePeriods(task: ScheduleTask, now: number, endAt = Infinity): number[] {
  if (task.reportEveryDays === null) return [];
  const shiftMs = task.shiftMs ?? 0;
  let limit = Math.min(now, endAt);
  if (task.deadline) {
    const deadline = taipeiDate(taipeiAt(task.deadline, Math.floor(shiftMs / DAY_MS), "00:00"));
    limit = Math.min(limit, taipeiAt(deadline, 0, task.reportTime) - shiftMs);
  }
  const step = task.reportEveryDays * DAY_MS;
  const out: number[] = [];
  for (
    let p = firstDueAt(task.anchorAt, task.reportEveryDays, task.reportTime, shiftMs);
    p <= limit;
    p += step
  )
    out.push(p);
  const check = deadlineCheckAt(task);
  if (check !== null && check <= limit && !out.includes(check)) out.push(check);
  return out.sort((a, b) => a - b);
}

/** 現在回報的話一定要寫近況說明嗎（＝會是截止前檢查那一期的第一筆回報） */
export function noteRequired(
  task: ScheduleTask,
  now: number,
  filled: ReadonlySet<number>,
): boolean {
  if (task.progress >= 100) return false;
  const period = routinePeriod(task, now, filled);
  return period !== null && !filled.has(period) && isDeadlineCheck(task, period);
}

/** 這一期是截止前檢查嗎 */
export function isDeadlineCheck(task: ScheduleTask, period: number | null): boolean {
  return period !== null && period === deadlineCheckAt(task);
}

/** 這一期沒回報，多久之後變成需要協調（從截止時間算） */
export function missedGraceMs(task: ScheduleTask, period: number): number {
  return isDeadlineCheck(task, period) ? CHECK_GRACE_MS : REPORT_GRACE_MS;
}

/**
 * 這次例行回報屬於哪一期（epoch ms）；沒設定頻率 = null。filled = 已有人回報的期次。
 * 結果是還沒人回報的截止前檢查時，這次回報一定要寫近況說明（noteRequired）。
 */
export function routinePeriod(
  task: ScheduleTask,
  now: number,
  filled: ReadonlySet<number>,
): number | null {
  if (task.reportEveryDays === null) return null;
  const { last, next } = duesAround({ ...task, reportEveryDays: task.reportEveryDays }, now);
  return last !== null && !filled.has(last) ? last : next;
}

/**
 * 下次要回報的時間。沒設定頻率或已完工 = null。
 * overdue = 最近一期已過截止且還沒人回報（畫面顯示「已逾時」）
 * deadlineCheck = 這一期是截止前檢查
 */
export function nextReportAt(
  task: ScheduleTask,
  now: number,
  filled: ReadonlySet<number>,
): { dueAt: number; overdue: boolean; deadlineCheck: boolean } | null {
  if (task.reportEveryDays === null || task.progress >= 100) return null;
  const t = { ...task, reportEveryDays: task.reportEveryDays };
  const { last, next } = duesAround(t, now);
  if (last !== null && !filled.has(last))
    return { dueAt: last, overdue: true, deadlineCheck: isDeadlineCheck(task, last) };
  let due = next;
  while (filled.has(due)) due = dueAfter(t, due);
  return { dueAt: due, overdue: false, deadlineCheck: isDeadlineCheck(task, due) };
}

export type ReportReminder = {
  kind: "report_due" | "report_overdue";
  period: number;
  /** 這一期是截止前檢查（提醒文字不同） */
  deadlineCheck: boolean;
};

/** 這一期截止那天（台北日期）早上 REMINDER_TIME 的時間點；時光機快轉過的照專題日期算 */
export function reminderMorning(period: number, shiftMs = 0): number {
  return taipeiAt(taipeiDate(period + shiftMs), 0, REMINDER_TIME) - shiftMs;
}

/**
 * 排程每次執行時要發的提醒（dedupe 由通知的 dedupeKey 處理）：
 * - 下一期還沒人回報、已經到了截止那天早上 09:00 → 「今天要回報」（report_due）
 * - 最近一期已過截止還沒人回報、到了隔天早上 09:00 → 私下提醒（report_overdue）
 * 截止已過才排到的那一期（例如時光機一次跳過）不補「今天要回報」，只發私下提醒。
 */
export function remindersDue(
  task: ScheduleTask,
  now: number,
  filled: ReadonlySet<number>,
): ReportReminder[] {
  if (task.reportEveryDays === null || task.progress >= 100) return [];
  const shiftMs = task.shiftMs ?? 0;
  const { last, next } = duesAround({ ...task, reportEveryDays: task.reportEveryDays }, now);
  const out: ReportReminder[] = [];
  if (last !== null && !filled.has(last) && now >= reminderMorning(last, shiftMs) + DAY_MS)
    out.push({ kind: "report_overdue", period: last, deadlineCheck: isDeadlineCheck(task, last) });
  if (!filled.has(next) && now >= reminderMorning(next, shiftMs))
    out.push({ kind: "report_due", period: next, deadlineCheck: isDeadlineCheck(task, next) });
  return out;
}

/** 補回報期限：截止（回報日 23:59）之後 24 小時，也就是隔天 23:59 */
export const REPORT_GRACE_MS = DAY_MS;

/**
 * 一直沒有補回報 → 需要協調。
 * 從「最後一次回報（任何種類、任何負責人）之後」第一個沒人回報的期次算起；
 * 那一期截止 + 24 小時（截止前檢查是 12 小時，missedGraceMs）還沒有新的回報，
 * 就回傳那一期（epoch ms），否則 null。
 * 只要再回報一次（例行、自由都算），起點就移到那次之後，事件自然結束。
 */
export function missedReportPeriod(
  task: ScheduleTask,
  now: number,
  filled: ReadonlySet<number>,
  lastReportAt: number | null,
): number | null {
  if (task.reportEveryDays === null || task.progress >= 100) return null;
  const t = { ...task, reportEveryDays: task.reportEveryDays };
  let due = dueAfter(t, lastReportAt ?? Number.NEGATIVE_INFINITY);
  while (filled.has(due)) due = dueAfter(t, due);
  return due + missedGraceMs(task, due) <= now ? due : null;
}
