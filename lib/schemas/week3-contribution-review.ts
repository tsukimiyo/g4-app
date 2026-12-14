// owner: D | 期末貢獻表確認（12/13 組上需求）：截止日到了開「貢獻表確認」聊天室，AI 依討論整理，過半確認才算數。
// API：GET /api/projects/[pid]/contribution-review、POST .../update（AI 依討論更新）、POST .../confirm（確認這一版）
import { z } from "zod";
import { id } from "./common";
import { Assignee } from "./division";
import { ContributionKind } from "./week3-contributions";

/** 貢獻表的一項：做了什麼、誰做的、各自負責的部分 */
export const ContributionItem = z.object({
  key: z.string().min(1),
  kind: ContributionKind,
  title: z.string().min(1).max(40),
  /** 系統紀錄對應的任務；討論中新增的 = null */
  taskId: z.string().nullable(),
  /** 負責的任務還沒完工 = false；其他都是 true */
  done: z.boolean(),
  people: z.array(Assignee).min(1),
});
export type ContributionItem = z.infer<typeof ContributionItem>;

/** 舊格式（12/14 以前）：一位組員一段「做了什麼」 */
export const ContributionParagraph = z.object({ memberId: id, text: z.string() });
export type ContributionParagraph = z.infer<typeof ContributionParagraph>;

export const ContributionReview = z.object({
  channelId: id,
  openedAt: z.string(),
  /** 0 = 還沒有草稿；每次 AI 更新加一 */
  version: z.number().int().nonnegative(),
  /** 還沒整理過 = null（舊格式的草稿也當作 null，下次更新會重建） */
  draft: z.array(ContributionItem).nullable(),
  draftedAt: z.string().nullable(),
  draftedBy: id.nullable(),
  /** 過半確認的正式版本；之後再更新草稿要重新確認 */
  confirmed: z.array(ContributionItem).nullable(),
  confirmedVersion: z.number().int().nullable(),
  confirmedAt: z.string().nullable(),
  /** 助教查看頁的路徑（不用登入）；還沒有正式版本 = null */
  taPath: z.string().nullable(),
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

/** 確認後寄給助教的結果：沒填助教信箱 = no_ta；網站沒設定寄信 = not_configured */
export const TaContributionEmail = z.enum(["sent", "failed", "no_ta", "not_configured"]);
export type TaContributionEmail = z.infer<typeof TaContributionEmail>;

/** 確認的結果；taEmail：這一票讓它過半才有值 */
export const ConfirmContributionReviewResponse = ContributionReviewResponse.extend({
  taEmail: TaContributionEmail.nullable(),
});
export type ConfirmContributionReviewResponse = z.infer<typeof ConfirmContributionReviewResponse>;

/** 更新的結果；openQuestions 不存資料庫，只有按更新的人看得到這一次 */
export const UpdateContributionReviewResponse = ContributionReviewResponse.extend({
  /** false = 這次討論沒有要改的地方，版本與確認票不變 */
  changed: z.boolean(),
  openQuestions: z.array(z.string()),
});
export type UpdateContributionReviewResponse = z.infer<typeof UpdateContributionReviewResponse>;

/** 請 AI 依討論更新；expectedVersion = 畫面上看到的版本（有人剛更新過就 409） */
export const UpdateContributionReviewInput = z
  .object({ expectedVersion: z.number().int().min(0) })
  .strict();
/** 確認這一版 */
export const ConfirmContributionReviewInput = z
  .object({ version: z.number().int().min(1) })
  .strict();
