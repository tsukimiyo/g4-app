// POST /api/cron/tick — 排程入口（每 5 分鐘由 Supabase pg_cron + pg_net 呼叫，設定見 docs/setup.md）
// owner：D（W2）｜spec-changes #37
// 注意：Vercel Cron 的免費方案一天只能跑一次，不能當每 5 分鐘的備案。
// 回報提醒、逾時提醒、錯過重新回報通知、補做檢查分配（lib/reviews/reminders.ts）。
// Week 3：需要協調寫進 events、求助逾時、橘轉紅、紅色寄信給助教（lib/events/machine.ts）。
// 專題截止日到了開「貢獻表確認」聊天室（lib/contrib/review.ts）。
import { ApiError, handle, json } from "@/lib/api/http";
import { serverEnv } from "@/lib/env";
import { runScheduledPass } from "@/lib/events/scheduled-pass";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

export const POST = handle(async (req: Request) => {
  if (req.headers.get("authorization") !== `Bearer ${serverEnv.cronSecret()}`) {
    throw new ApiError(401, "UNAUTHORIZED", "cron secret 不正確");
  }
  const db = createAdminClient();
  const { now, reminders, events, contribReviews } = await runScheduledPass(db);
  return json({
    ok: true,
    ranAt: new Date(now).toISOString(),
    ...reminders,
    events,
    contribReviews,
  });
});
