import { z } from "zod";
import { id } from "./common";

export const ContributionKind = z.enum(["owner", "help", "takeover", "coordination"]);
export const Contribution = z.object({
  id, memberId: id, kind: ContributionKind, content: z.string(),
  taskId: id.nullable(), eventId: id.nullable(), createdAt: z.string(),
});
export const ContributionCounts = z.object({
  memberId: id, displayName: z.string(), reportCount: z.number().int().nonnegative(),
  reviewCount: z.number().int().nonnegative(),
});
export const ContributionsResponse = z.object({
  members: z.array(ContributionCounts.extend({ contributions: z.array(Contribution) })),
});
export type ContributionsResponse = z.infer<typeof ContributionsResponse>;
