// POST /api/projects/[pid]/contribution-review/vote — 同意或拒絕目前這一版貢獻表（可以改票）
// 同意過半就定案、不能再改；定案＋全員交互評就寄給助教（lib/contrib/final-review.ts）。owner: D（12/19 組上決議）
import { requireMember } from "@/lib/api/auth";
import { handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { closeFinalReviews } from "@/lib/contrib/final-review";
import { loadContributionReview, voteContributionReview } from "@/lib/contrib/review";
import { id } from "@/lib/schemas/common";
import {
  VoteContributionReviewInput,
  VoteContributionReviewResponse,
} from "@/lib/schemas/week3-contribution-review";
import { createAdminClient } from "@/lib/supabase/admin";
import { reviewError } from "../_shared";

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, VoteContributionReviewInput);
  const db = createAdminClient();
  let confirmed = false;
  try {
    confirmed = await voteContributionReview(db, pid, member.id, input.version, input.choice);
  } catch (err) {
    reviewError(err);
  }
  // 定案了：全員都交互評的話現在就寄（失敗交給排程，不影響這一票）
  if (confirmed)
    await closeFinalReviews(db, Date.now(), pid).catch((err) =>
      console.error("期末貢獻表收尾失敗", err),
    );
  const review = await loadContributionReview(db, pid, member.id);
  return json(VoteContributionReviewResponse.parse({ review }));
});
