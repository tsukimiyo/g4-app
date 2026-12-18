// GET  /api/projects/[pid]/peer-review — 互評的狀態與自己填過的（看不到別人的）
// POST /api/projects/[pid]/peer-review — 交（或重交）自己的互評；全員交了且貢獻表已定案就寄給助教
// owner: D（12/19 組上決議）｜做法見 lib/contrib/final-review.ts
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import {
  closeFinalReviews,
  loadPeerReview,
  PeerReviewError,
  submitPeerReview,
} from "@/lib/contrib/final-review";
import { id } from "@/lib/schemas/common";
import { PeerReviewResponse, SubmitPeerReviewInput } from "@/lib/schemas/week4-peer-review";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const peerReview = await loadPeerReview(createAdminClient(), pid, member.id);
  return json(PeerReviewResponse.parse({ peerReview }));
});

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, SubmitPeerReviewInput);
  const db = createAdminClient();
  try {
    await submitPeerReview(db, pid, member.id, input.items);
  } catch (err) {
    if (!(err instanceof PeerReviewError)) throw err;
    if (err.code === "NOT_OPEN")
      throw new ApiError(404, "PEER_REVIEW_NOT_OPEN", "專題截止日還沒到，還不能互評");
    if (err.code === "CLOSED")
      throw new ApiError(409, "PEER_REVIEW_CLOSED", "互評已經結束並寄給助教了");
    throw new ApiError(400, "PEER_REVIEW_INCOMPLETE", "每位組員（含自己）都要評分");
  }
  await closeFinalReviews(db, Date.now(), pid).catch((err) =>
    console.error("期末貢獻表收尾失敗", err),
  );
  const peerReview = await loadPeerReview(db, pid, member.id);
  return json(PeerReviewResponse.parse({ peerReview }));
});
