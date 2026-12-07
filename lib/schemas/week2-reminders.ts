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
