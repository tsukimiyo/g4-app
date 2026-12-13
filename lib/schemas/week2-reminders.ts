// owner: D | Week 2 reminder test mode (spec-changes #37). Contract for A (demo 用的按鈕).
import { z } from "zod";

// POST /api/projects/[pid]/reminders/test：只對這個專題、用指定的時間跑一次排程
// （不用等到真的回報時間就能 demo 回報提醒、逾時提醒、錯過重新回報）
export const ReminderTestInput = z
  .object({
    // 模擬「現在」往後幾分鐘；0 = 現在。最多 14 天
    advanceMinutes: z
      .number()
      .int()
      .min(0)
      .max(14 * 24 * 60)
      .default(0),
  })
  .strict();
export type ReminderTestInput = z.infer<typeof ReminderTestInput>;

export const ReminderPassResult = z.object({
  ranAt: z.string(),
  reviewJobs: z.number().int().nonnegative(),
  reportReminders: z.number().int().nonnegative(),
  recheckMissed: z.number().int().nonnegative(),
  /** 私下提醒後 24 小時仍沒補回報 → 需要協調（全組通知的筆數） */
  reportMissed: z.number().int().nonnegative(),
  /** 任務截止日已過還沒完工 → 需要協調（全組通知的筆數） */
  deadlineMissed: z.number().int().nonnegative(),
});
export type ReminderPassResult = z.infer<typeof ReminderPassResult>;

/** Week 3 事件排程（lib/events/machine.ts 的 runEventPass）：cron 與時光機的回傳 */
export const EventPassResult = z.object({
  /** 求助 24 小時沒人接受 → 轉成需要協調 */
  helpExpired: z.number().int().nonnegative(),
  /** 新開的需要協調事件 */
  created: z.number().int().nonnegative(),
  /** 情況自己消失、沒人協調 → 自動結束 */
  autoResolved: z.number().int().nonnegative(),
  /** 橘色 24 小時沒結束 → 轉紅色 */
  turnedRed: z.number().int().nonnegative(),
  /** 紅色事件由 AI 提出 3 個方案 */
  proposals: z.number().int().nonnegative(),
  /** 採用的方案轉成分工草稿（之前有人在編輯、這次補做的） */
  drafts: z.number().int().nonnegative(),
  /** 紅色 24 小時沒結束 → 寄信給助教（測試專題是模擬） */
  emailed: z.number().int().nonnegative(),
});
export type EventPassResult = z.infer<typeof EventPassResult>;
