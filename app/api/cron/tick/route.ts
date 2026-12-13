// POST /api/cron/tick — 排程入口（每 5 分鐘由 Supabase pg_cron + pg_net 呼叫，設定見 docs/setup.md）
// owner：D（W2）｜spec-changes #37
// 注意：Vercel Cron 的免費方案一天只能跑一次，不能當每 5 分鐘的備案。
// 回報提醒、逾時提醒、錯過重新回報通知、補做檢查分配（lib/reviews/reminders.ts）。
// Week 3：需要協調寫進 events、求助逾時、橘轉紅、紅色寄信給助教（lib/events/machine.ts）。
// 專題截止日到了開「貢獻表確認」聊天室（lib/contrib/review.ts）。
import { ApiError, handle, json } from "@/lib/api/http";
import { serverEnv } from "@/lib/env";
import { runEventPass } from "@/lib/events/machine";
import { openContributionReviews } from "@/lib/contrib/review";
import { runReminderPass } from "@/lib/reviews/reminders";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

export const POST = handle(async (req: Request) => {
  if (req.headers.get("authorization") !== `Bearer ${serverEnv.cronSecret()}`) {
    throw new ApiError(401, "UNAUTHORIZED", "cron secret 不正確");
  }
  const now = Date.now();
  const db = createAdminClient();
  const result = await runReminderPass(db, { now });
  const events = await runEventPass(db, { now });
  // 專題截止日到了 → 開「貢獻表確認」聊天室（D 12/13）
  // 失敗不影響前面已完成的提醒與事件（例如雲端還沒套用貢獻表的 migration）
  const contribReviews = await openContributionReviews(db, now).catch((err: unknown) => {
    console.error("開貢獻表確認聊天室失敗", err);
    return null;
  });
  return json({ ok: true, ranAt: new Date(now).toISOString(), ...result, events, contribReviews });
});
