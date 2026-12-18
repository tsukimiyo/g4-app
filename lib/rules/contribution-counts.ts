// 貢獻表的「完成回報 x／y」「完成檢查 x／y」（12/19 組上決議）。owner：D
// 純函式（now 當參數傳入）。測試：tests/unit/contribution-counts.test.ts
// - 回報：只算排定的例行回報期次，一期算一次；自由回報、重新回報不算。共同負責的任務一期只要一個人回報，大家都算
// - 應完成 = 已經到期的期次（duePeriods）；以前排程（改頻率前）已經有人回報的期次也算進去
// - 檢查：系統指派的檢查，做完幾個／被指派幾個
import { duePeriods, type ScheduleTask } from "./report-schedule";

export type PeriodCount = { done: number; due: number };

export type CountTask = {
  schedule: ScheduleTask;
  assigneeIds: readonly string[];
  /** 已有人回報的例行回報期次（epoch ms） */
  filled: readonly number[];
  /** 第一次回報 100% 的時間；還沒完工 = null */
  completedAt: number | null;
};

export function reportCounts(tasks: readonly CountTask[], now: number): Map<string, PeriodCount> {
  const out = new Map<string, PeriodCount>();
  for (const t of tasks) {
    const filled = new Set(t.filled.filter((p) => p <= now));
    const due = new Set([...duePeriods(t.schedule, now, t.completedAt ?? Infinity), ...filled]);
    for (const id of new Set(t.assigneeIds)) {
      const c = out.get(id) ?? { done: 0, due: 0 };
      c.done += filled.size;
      c.due += due.size;
      out.set(id, c);
    }
  }
  return out;
}

export function reviewCounts(
  reviews: readonly { reviewerId: string; reviewed: boolean }[],
): Map<string, PeriodCount> {
  const out = new Map<string, PeriodCount>();
  for (const r of reviews) {
    const c = out.get(r.reviewerId) ?? { done: 0, due: 0 };
    c.due += 1;
    if (r.reviewed) c.done += 1;
    out.set(r.reviewerId, c);
  }
  return out;
}
