// owner: D | 時光機（測試專題才能用；12/8 組上決議）。做法見 migration week2_time_machine
import { z } from "zod";
import { EventPassResult, ReminderPassResult } from "./week2-reminders";

/** 畫面上的快轉按鈕（分鐘） */
export const TIME_TRAVEL_STEPS = [
  { minutes: 60, label: "＋1 小時" },
  { minutes: 120, label: "＋2 小時" },
  { minutes: 720, label: "＋12 小時" },
  { minutes: 1440, label: "＋1 天" },
  { minutes: 2880, label: "＋2 天" },
] as const;

// POST /api/projects/[pid]/time-travel（只能往前；一次最多 7 天）
export const TimeTravelInput = z
  .object({
    minutes: z
      .number()
      .int()
      .min(1)
      .max(7 * 1440),
  })
  .strict();
export type TimeTravelInput = z.infer<typeof TimeTravelInput>;

export const TimeTravelResult = z.object({
  /** 累計快轉了幾分鐘 */
  timeShiftMinutes: z.number().int().nonnegative(),
  /** 這次截止日等日期往前移了幾天（累計每滿 24 小時一天） */
  shiftedDays: z.number().int().nonnegative(),
  /** 快轉後馬上跑一次排程（提醒、檢查分配、錯過重新回報） */
  reminders: ReminderPassResult.omit({ ranAt: true }),
  /** Week 3 事件排程（轉紅色、寄信給助教等） */
  events: EventPassResult,
});
export type TimeTravelResult = z.infer<typeof TimeTravelResult>;

/** 「已快轉 1 天 2 小時」 */
export function shiftLabel(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const parts = [d && `${d} 天`, h && `${h} 小時`, m && `${m} 分鐘`].filter(Boolean);
  return parts.length ? parts.join(" ") : "0 小時";
}
