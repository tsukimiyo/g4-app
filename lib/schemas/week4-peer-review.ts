// owner: D | 期末互評（12/19 組上決議）：專題截止日到了跟貢獻表一起開始，3 天內完成。
// 每位組員（含自己）0–10 分必填、評語選填。只有自己看得到自己填的；寄給助教的附件裡才有全部的互評。
// API：GET／POST /api/projects/[pid]/peer-review
import { z } from "zod";
import { id } from "./common";

export const PeerReviewEntry = z.object({
  revieweeId: id,
  score: z.number().int().min(0).max(10),
  comment: z.string().trim().max(500).nullable(),
});
export type PeerReviewEntry = z.infer<typeof PeerReviewEntry>;

export const SubmitPeerReviewInput = z.object({ items: z.array(PeerReviewEntry).min(1) }).strict();

export const PeerReviewState = z.object({
  /** 專題截止日還沒到 = not_open；已寄給助教 = closed */
  status: z.enum(["not_open", "open", "closed"]),
  /** 期限（已加上時光機快轉量）；還沒開始 = null */
  deadlineAt: z.string().nullable(),
  myId: id,
  /** 自己排第一，其他照加入順序 */
  members: z.array(z.object({ id, displayName: z.string(), color: z.string() })),
  /** 自己交過的；還沒交 = null */
  mine: z.array(PeerReviewEntry).nullable(),
});
export type PeerReviewState = z.infer<typeof PeerReviewState>;

export const PeerReviewResponse = z.object({ peerReview: PeerReviewState });
export type PeerReviewResponse = z.infer<typeof PeerReviewResponse>;
