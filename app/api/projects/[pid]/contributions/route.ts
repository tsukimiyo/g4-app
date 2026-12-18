// owner: C | 貢獻紀錄（D 12/13：讀取搬到 lib/contrib/review.ts 的 loadContributionMembers，期末貢獻表確認共用）
// 12/19 組上決議：完成回報、檢查的期數在期末討論開始（專題截止日）之前只看得到自己的
import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { loadContributionMembers } from "@/lib/contrib/review";
import { id } from "@/lib/schemas/common";
import { ContributionsResponse } from "@/lib/schemas/week3-contributions";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const db = createAdminClient();
  const review = await db
    .from("contribution_reviews")
    .select("project_id")
    .eq("project_id", pid)
    .maybeSingle();
  if (review.error) throw review.error;
  const members = await loadContributionMembers(db, pid, {
    now: Date.now(),
    visibleTo: review.data ? null : member.id,
  });
  return json(ContributionsResponse.parse({ members }));
});
