// POST /api/projects/[pid]/reminders/test — 測試模式：手動觸發這個專題的排程
// owner: D（W2）｜spec-changes #37
// 組員都能按（demo 用）。只影響這個專題；送出的提醒有 dedupeKey，之後真正的排程不會再發同一期。
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember } from "@/lib/api/auth";
import { handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { runReminderPass } from "@/lib/reviews/reminders";
import { ReminderPassResult, ReminderTestInput } from "@/lib/schemas/week2-reminders";
import { createAdminClient } from "@/lib/supabase/admin";

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  await requireMember(pid);
  const input = await parseBody(req, ReminderTestInput);
  const now = Date.now() + input.advanceMinutes * 60_000;
  const result = await runReminderPass(createAdminClient(), { now, projectId: pid });
  return json(ReminderPassResult.parse({ ranAt: new Date(now).toISOString(), ...result }));
});
