// POST /api/projects/[pid]/contribution-review/confirm — 確認目前這一版貢獻表；過半就成為正式版本，並把連結寄給助教
// owner: D（12/13 組上需求）
import { requireMember } from "@/lib/api/auth";
import { handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { confirmContributionReview, loadContributionReview } from "@/lib/contrib/review";
import { id } from "@/lib/schemas/common";
import {
  ConfirmContributionReviewInput,
  ConfirmContributionReviewResponse,
} from "@/lib/schemas/week3-contribution-review";
import { createAdminClient } from "@/lib/supabase/admin";
import { reviewError } from "../_shared";

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, ConfirmContributionReviewInput);
  const db = createAdminClient();
  let taEmail: Awaited<ReturnType<typeof confirmContributionReview>>;
  try {
    taEmail = await confirmContributionReview(db, pid, member.id, input.version);
  } catch (err) {
    reviewError(err);
  }
  const review = await loadContributionReview(db, pid, member.id);
  return json(ConfirmContributionReviewResponse.parse({ review, taEmail }));
});
