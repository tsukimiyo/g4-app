// POST /api/projects/[pid]/time-travel — 時光機：把這個測試專題的時間往前推 N 分鐘
// owner: D（12/8 組上決議）｜做法見 supabase/migrations/20261209090000_week2_time_machine.sql
// 只有測試專題可以用（建立時勾選）；組員都能按。快轉後馬上跑一次排程，提醒與需要協調會照實出現。
// 12/14：要呼叫 AI 的步驟（紅色事件提方案、方案轉分工草稿）改在回應之後跑（after），
// 時光機不用等 AI；結果會透過 realtime 出現在事件頁。
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { bestEffort } from "@/lib/notifications/notify";
import { after } from "next/server";
import { openContributionReviews } from "@/lib/contrib/review";
import { runEventAiPass, runEventPass } from "@/lib/events/machine";
import { runReminderPass } from "@/lib/reviews/reminders";
import { TimeTravelInput, TimeTravelResult } from "@/lib/schemas/week2-time-machine";
import { createAdminClient } from "@/lib/supabase/admin";

// after() 裡的 AI 呼叫會用到這個時間上限
export const maxDuration = 120;

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, TimeTravelInput);
  const db = createAdminClient();
  const { data, error } = await db.rpc("week2_time_travel", {
    p_project_id: pid,
    p_member_id: member.id,
    p_minutes: input.minutes,
  });
  if (error) {
    if (error.message.includes("NOT_TEST_PROJECT"))
      throw new ApiError(403, "NOT_TEST_PROJECT", "只有測試專題可以使用時光機");
    if (error.message.includes("INVALID_MINUTES"))
      throw new ApiError(400, "VALIDATION_FAILED", "一次最多快轉 7 天");
    throw error;
  }
  const shifted = data as { timeShiftMinutes: number; shiftedDays: number };
  const reminders = await runReminderPass(db, { projectId: pid });
  const events = await runEventPass(db, { projectId: pid, deferAi: true });
  // 失敗不影響快轉（例如雲端還沒套用貢獻表的 migration）
  await bestEffort(() => openContributionReviews(db, Date.now(), pid));
  after(() => bestEffort(() => runEventAiPass(db, { projectId: pid })));
  return json(
    TimeTravelResult.parse({
      ...shifted,
      reminders,
      events,
    }),
  );
});
