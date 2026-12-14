// POST /api/projects/[pid]/contribution-review/update — 請 AI 依聊天室的討論更新貢獻表（新的一版，要重新確認）
// owner: D（12/13 組上需求）｜第一次會先依系統的貢獻紀錄整理（不用 AI），再依討論修改（E 的 reviseContributions）
import { requireMember } from "@/lib/api/auth";
import { handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { loadContributionReview, updateContributionDraft } from "@/lib/contrib/review";
import { id } from "@/lib/schemas/common";
import {
  UpdateContributionReviewInput,
  UpdateContributionReviewResponse,
} from "@/lib/schemas/week3-contribution-review";
import { createAdminClient } from "@/lib/supabase/admin";
import { reviewError } from "../_shared";

/** AI 呼叫可能要幾十秒 */
export const maxDuration = 120;

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, UpdateContributionReviewInput);
  const db = createAdminClient();
  let result: Awaited<ReturnType<typeof updateContributionDraft>>;
  try {
    result = await updateContributionDraft(db, pid, member.id, input.expectedVersion);
  } catch (err) {
    reviewError(err);
  }
  const review = await loadContributionReview(db, pid, member.id);
  return json(UpdateContributionReviewResponse.parse({ review, ...result }));
});
