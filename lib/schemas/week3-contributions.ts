import { z } from "zod";
import { id } from "./common";

export const ContributionKind = z.enum(["owner", "help", "takeover", "coordination"]);
export const Contribution = z.object({
  id, memberId: id, kind: ContributionKind, content: z.string(),
  taskId: id.nullable(), eventId: id.nullable(), createdAt: z.string(),
});
/** 12/19：已完成／應完成的期數（回報）或次數（系統指派的檢查） */
export const PeriodCount = z.object({
  done: z.number().int().nonnegative(),
  due: z.number().int().nonnegative(),
});
export type PeriodCount = z.infer<typeof PeriodCount>;
export const ContributionCounts = z.object({
  memberId: id, displayName: z.string(),
  /** 已完成的回報期數、檢查次數（E 的貢獻整理用；看不到的時候是 0） */
  reportCount: z.number().int().nonnegative(),
  reviewCount: z.number().int().nonnegative(),
  /** 12/19：期末討論開始前只看得到自己的（別人的 = null） */
  reports: PeriodCount.nullable(),
  reviews: PeriodCount.nullable(),
});
export const ContributionsResponse = z.object({
  members: z.array(ContributionCounts.extend({ contributions: z.array(Contribution) })),
});
export type ContributionsResponse = z.infer<typeof ContributionsResponse>;
