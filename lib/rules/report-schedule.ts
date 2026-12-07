// 例行回報的期次、下次回報時間與提醒。owner：D（W2）｜spec-changes #37
// 純函式（now 當參數傳入）。測試：tests/unit/report-schedule.test.ts
//
// 期次規則（與 migration week2_reports_reviews 的 week2_routine_period() 一致，改一邊要改另一邊）：
// - anchor = 最後一次設定回報頻率的時間（沒有紀錄就用任務建立時間），取台北日期 A
// - 第 k 期（k ≥ 1）的截止 = A + k × N 天的 reportTime（台北時間）
// - 例行回報屬於哪一期：最近一個已過的截止還沒人回報 → 補那一期（遲交）；否則算下一期（提早）
// - 共同負責的任務一期只要一個人回報
// - 截止時提醒、超過 2 小時仍沒回報再私下提醒一次；已完工的任務不再排程
// - 私下提醒後再 24 小時（截止 + 26 小時）還是沒有任何回報 → 需要協調（12/8 組上決議）
// - 測試專題用時光機快轉過（shiftMs）：起算點已被往前推，算台北日期時先加回去、結果再減掉，
//   期次才會跟著前進（每天幾點的對齊不變）。一般專題 shiftMs = 0

/** 台灣沒有日光節約，固定 UTC+8 */
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const OVERDUE_REMINDER_MS = 2 * 60 * 60 * 1000;
/** 被提出疑問後要在幾天內重新回報 */
export const RECHECK_WINDOW_MS = 2 * DAY_MS;

export type ScheduleTask = {
  reportEveryDays: number | null;
  reportTime: string; // HH:MM
  anchorAt: string; // ISO timestamp
  progress: number;
  /** 時光機累計快轉（毫秒）；一般專題 0 */
  shiftMs?: number;
};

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

/** now 之前（含）最近一期的截止（還沒到第 1 期 = null）與 now 之後的下一期截止 */
export function duesAround(
  task: Pick<ScheduleTask, "reportTime" | "anchorAt" | "shiftMs"> & { reportEveryDays: number },
  now: number,
): { last: number | null; next: number } {
  const first = firstDueAt(task.anchorAt, task.reportEveryDays, task.reportTime, task.shiftMs);
  const step = task.reportEveryDays * DAY_MS;
  if (now < first) return { last: null, next: first };
  const last = first + Math.floor((now - first) / step) * step;
  return { last, next: last + step };
}

/** 這次例行回報屬於哪一期（epoch ms）；沒設定頻率 = null。filled = 已有人回報的期次 */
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
 */
export function nextReportAt(
  task: ScheduleTask,
  now: number,
  filled: ReadonlySet<number>,
): { dueAt: number; overdue: boolean } | null {
  if (task.reportEveryDays === null || task.progress >= 100) return null;
  const step = task.reportEveryDays * DAY_MS;
  const { last, next } = duesAround({ ...task, reportEveryDays: task.reportEveryDays }, now);
  if (last !== null && !filled.has(last)) return { dueAt: last, overdue: true };
  let due = next;
  while (filled.has(due)) due += step;
  return { dueAt: due, overdue: false };
}

export type ReportReminder = { kind: "report_due" | "report_overdue"; period: number };

/** 排程每次執行時要發的提醒（只看最近一期；dedupe 由通知的 dedupeKey 處理） */
export function remindersDue(
  task: ScheduleTask,
  now: number,
  filled: ReadonlySet<number>,
): ReportReminder[] {
  if (task.reportEveryDays === null || task.progress >= 100) return [];
  const { last } = duesAround({ ...task, reportEveryDays: task.reportEveryDays }, now);
  if (last === null || filled.has(last)) return [];
  const out: ReportReminder[] = [{ kind: "report_due", period: last }];
  if (now >= last + OVERDUE_REMINDER_MS) out.push({ kind: "report_overdue", period: last });
  return out;
}

/** 補回報期限：私下提醒（截止 + 2 小時）之後再 24 小時 */
export const REPORT_GRACE_MS = OVERDUE_REMINDER_MS + DAY_MS;

/**
 * 一直沒有補回報 → 需要協調。
 * 從「最後一次回報（任何種類、任何負責人）之後」第一個沒人回報的期次算起；
 * 那一期截止 + 26 小時還沒有新的回報，就回傳那一期（epoch ms），否則 null。
 * 只要再回報一次（例行、自由都算），起點就移到那次之後，事件自然結束。
 */
export function missedReportPeriod(
  task: ScheduleTask,
  now: number,
  filled: ReadonlySet<number>,
  lastReportAt: number | null,
): number | null {
  if (task.reportEveryDays === null || task.progress >= 100) return null;
  const step = task.reportEveryDays * DAY_MS;
  const first = firstDueAt(task.anchorAt, task.reportEveryDays, task.reportTime, task.shiftMs);
  let due =
    lastReportAt === null || lastReportAt < first
      ? first
      : first + (Math.floor((lastReportAt - first) / step) + 1) * step;
  while (filled.has(due)) due += step;
  return due + REPORT_GRACE_MS <= now ? due : null;
}
