// owner: D | 期末貢獻表確認（12/13 組上需求）：截止日到了開「貢獻表確認」聊天室，AI 依討論整理，過半確認才算數。
// API：GET /api/projects/[pid]/contribution-review、POST .../update（AI 依討論更新）、POST .../vote（同意／拒絕這一版）
// 12/19 組上決議：同意過半就定案不能再改；和互評一起在 3 天內完成，一起寄給助教（只寄一次）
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

/** 任務在哪個里程碑（貢獻表依「人 → 里程碑 → 任務」排，12/19 組上決議） */
export const ContributionMilestones = z.object({
  /** 照開始日排 */
  milestones: z.array(z.object({ id, name: z.string() })),
  /** taskId → milestoneId；不在任何里程碑的任務不列 */
  taskMilestones: z.record(z.string(), id),
});
export type ContributionMilestones = z.infer<typeof ContributionMilestones>;

export const ContributionVoteChoice = z.enum(["accept", "reject"]);
export type ContributionVoteChoice = z.infer<typeof ContributionVoteChoice>;

/** 3 天到了還沒完成：貢獻表用最新的草稿（沒有就用系統整理的清單） */
export const FinalKind = z.enum(["confirmed", "timeout"]);

export const ContributionReview = z.object({
  channelId: id,
  openedAt: z.string(),
  /** 貢獻表與互評的期限（開始後 3 天）；已加上時光機快轉量，畫面直接顯示 */
  deadlineAt: z.string(),
  /** 0 = 還沒有草稿；每次 AI 更新加一（只給程式比對用，畫面不顯示版本） */
  version: z.number().int().nonnegative(),
  /** 還沒整理過 = null（舊格式的草稿也當作 null，下次更新會重建） */
  draft: z.array(ContributionItem).nullable(),
  draftedAt: z.string().nullable(),
  draftedBy: id.nullable(),
  /** 同意過半的貢獻表；確認後不能再修改 */
  confirmed: z.array(ContributionItem).nullable(),
  confirmedVersion: z.number().int().nullable(),
  confirmedAt: z.string().nullable(),
  /** 已寄給助教（貢獻表定案＋全員互評，或 3 天到了）；之後什麼都不能改 */
  closedAt: z.string().nullable(),
  /** 寄出去的貢獻表；還沒寄 = null */
  final: z.array(ContributionItem).nullable(),
  finalKind: FinalKind.nullable(),
  taEmail: z.enum(["sent", "failed", "no_ta", "not_configured"]).nullable(),
  /** 助教查看頁的路徑（不用登入）；還沒寄出 = null */
  taPath: z.string().nullable(),
  /** 目前這一版的投票：只有人數，不顯示誰投了什麼（12/19 組上決議） */
  votes: z.object({
    accepts: z.number().int().nonnegative(),
    rejects: z.number().int().nonnegative(),
    needed: z.number().int().positive(),
    mine: ContributionVoteChoice.nullable(),
  }),
  /** 互評：有沒有交、全組交了幾個人（不顯示是誰） */
  peer: z.object({
    submitted: z.boolean(),
    submittedCount: z.number().int().nonnegative(),
    memberCount: z.number().int().positive(),
  }),
  /** 上次整理之後聊天室又有幾則新訊息（還沒整理過 = 全部） */
  newMessages: z.number().int().nonnegative(),
  /** 聊天室有沒有開 AI 讀取（關掉就不能請 AI 整理） */
  allowAi: z.boolean(),
}).extend(ContributionMilestones.shape);
export type ContributionReview = z.infer<typeof ContributionReview>;

export const ContributionReviewResponse = z.object({ review: ContributionReview.nullable() });
export type ContributionReviewResponse = z.infer<typeof ContributionReviewResponse>;

/** 寄給助教的結果：沒填助教信箱 = no_ta；網站沒設定寄信 = not_configured */
export const TaContributionEmail = z.enum(["sent", "failed", "no_ta", "not_configured"]);
export type TaContributionEmail = z.infer<typeof TaContributionEmail>;

export const VoteContributionReviewResponse = ContributionReviewResponse;
export type VoteContributionReviewResponse = z.infer<typeof VoteContributionReviewResponse>;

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
/** 同意或拒絕目前這一版（可以改票）；同意過半就定案 */
export const VoteContributionReviewInput = z
  .object({ version: z.number().int().min(1), choice: ContributionVoteChoice })
  .strict();
