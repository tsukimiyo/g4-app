// GET /api/projects/[pid]/contribution-review — 期末貢獻表確認的狀態（還沒到截止日 = review: null）
// owner: D（12/13 組上需求）｜做法見 lib/contrib/review.ts
import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { loadContributionReview } from "@/lib/contrib/review";
import { id } from "@/lib/schemas/common";
import { ContributionReviewResponse } from "@/lib/schemas/week3-contribution-review";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const review = await loadContributionReview(createAdminClient(), pid, member.id);
  return json(ContributionReviewResponse.parse({ review }));
});
