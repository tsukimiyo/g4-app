// owner: D | Week 2 anonymous review, questions and re-report (spec-changes #37). Contract for A.
//
// - 每次送出回報（例行、自由、重新回報），送出的人會被分配一筆別人的回報去檢查（沒有就等下一位）
// - 檢查人的身分永遠不會出現在任何回應裡；回報人只看到改寫後的疑問
//
// GET  /api/projects/[pid]/reviews        → ReviewInbox（我要檢查的、別人對我的疑問）
// POST /api/reviews/[rid]                  → 送出檢查結果（ReviewResultInput）
// POST /api/checkins/[cid]/questions       → 對任何一筆別人的回報匿名提問（AskQuestionInput）
// POST /api/checkins/[cid]/recheck         → 被提出疑問後重新回報（RecheckInput，2 天內）
import { z } from "zod";
import { id } from "./common";
import { CheckinProgress } from "./week2-checkins";

const question = z.string().trim().min(1).max(200);

export const ReviewResultInput = z.discriminatedUnion("result", [
  z.object({ result: z.literal("ok") }).strict(),
  z.object({ result: z.literal("question"), question }).strict(),
]);
export type ReviewResultInput = z.infer<typeof ReviewResultInput>;

export const AskQuestionInput = z.object({ question }).strict();
export type AskQuestionInput = z.infer<typeof AskQuestionInput>;
export const AskQuestionResult = z.object({ reviewId: id });
export type AskQuestionResult = z.infer<typeof AskQuestionResult>;

export const RecheckInput = z
  .object({
    progress: CheckinProgress,
    // 必填：回應疑問的說明，第二位檢查人要對照疑問判斷
    note: z.string().trim().min(1).max(500),
    requestId: id.optional(),
  })
  .strict();
export type RecheckInput = z.infer<typeof RecheckInput>;

/** 被檢查的那筆回報（檢查人看得到回報人是誰；回報人看不到檢查人是誰） */
export const ReviewedCheckin = z.object({
  id,
  taskId: id,
  taskTitle: z.string(),
  memberId: id,
  memberName: z.string(),
  progress: z.number().int(),
  previousProgress: z.number().int().nullable(), // 同一任務上一筆回報的進度；第一次回報 = null
  note: z.string().nullable(),
  kind: z.enum(["routine", "free", "recheck"]),
  createdAt: z.string(),
});
export type ReviewedCheckin = z.infer<typeof ReviewedCheckin>;

export const AssignedReview = z.object({
  reviewId: id,
  round: z.number().int(), // 2 = 重新回報後的第二輪檢查
  createdAt: z.string(),
  checkin: ReviewedCheckin,
  // 第二輪：第一輪的疑問（改寫後的文字，不含第一位檢查人），對照 checkin.note 的回覆；第一輪 = null
  previousQuestion: z.string().nullable(),
});
export type AssignedReview = z.infer<typeof AssignedReview>;

export const ReceivedQuestion = z.object({
  reviewId: id,
  checkinId: id,
  /** 求助按鈕用（Week 3）；舊資料沒有 */
  taskId: id.optional(),
  taskTitle: z.string(),
  source: z.enum(["assigned", "manual"]), // assigned = 分配的檢查；manual = 其他組員主動提問
  round: z.number().int(),
  question: z.string(), // 中立改寫後的文字（E 的改寫還沒接上前是原文）
  reviewedAt: z.string(),
  recheckDueAt: z.string().nullable(), // 只有第一輪分配的檢查有疑問時才需要重新回報
  rechecked: z.boolean(),
  /** 這個疑問開的需要協調事件已經結束（解決或寄信）：不用再處理（Week 3） */
  closed: z.boolean().optional(),
});
export type ReceivedQuestion = z.infer<typeof ReceivedQuestion>;

export const ReviewInbox = z.object({
  toReview: z.array(AssignedReview), // 我還沒完成的檢查
  questions: z.array(ReceivedQuestion), // 別人對我的回報提出的疑問（新到舊）
});
export type ReviewInbox = z.infer<typeof ReviewInbox>;

export const ReviewResult = z.object({ reviewId: id, result: z.enum(["ok", "question"]) });
export type ReviewResult = z.infer<typeof ReviewResult>;
