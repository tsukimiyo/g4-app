// owner: D | 期末貢獻表確認（12/13 組上需求）：截止日到了開「貢獻表確認」聊天室，AI 依討論整理，過半確認才算數。
// API：GET /api/projects/[pid]/contribution-review、POST .../update（AI 依討論更新）、POST .../confirm（確認這一版）
import { z } from "zod";
import { id } from "./common";

/** 一位組員一段「做了什麼」 */
export const ContributionParagraph = z.object({ memberId: id, text: z.string() });
export type ContributionParagraph = z.infer<typeof ContributionParagraph>;

export const ContributionReview = z.object({
  channelId: id,
  openedAt: z.string(),
  /** 0 = 還沒有草稿；每次 AI 更新加一 */
  version: z.number().int().nonnegative(),
  draft: z.array(ContributionParagraph).nullable(),
  draftedAt: z.string().nullable(),
  draftedBy: id.nullable(),
  /** 過半確認的正式版本；之後再更新草稿要重新確認 */
  confirmed: z.array(ContributionParagraph).nullable(),
  confirmedVersion: z.number().int().nullable(),
  confirmedAt: z.string().nullable(),
  /** 目前這一版的確認 */
  votes: z.object({
    memberIds: z.array(id),
    needed: z.number().int().positive(),
    mine: z.boolean(),
  }),
  /** 上次整理之後聊天室又有幾則新訊息（還沒整理過 = 全部） */
  newMessages: z.number().int().nonnegative(),
  /** 聊天室有沒有開 AI 讀取（關掉就不能請 AI 整理） */
  allowAi: z.boolean(),
});
export type ContributionReview = z.infer<typeof ContributionReview>;

export const ContributionReviewResponse = z.object({ review: ContributionReview.nullable() });
export type ContributionReviewResponse = z.infer<typeof ContributionReviewResponse>;

/** 請 AI 依討論更新；expectedVersion = 畫面上看到的版本（有人剛更新過就 409） */
export const UpdateContributionReviewInput = z
  .object({ expectedVersion: z.number().int().min(0) })
  .strict();
/** 確認這一版 */
export const ConfirmContributionReviewInput = z
  .object({ version: z.number().int().min(1) })
  .strict();
