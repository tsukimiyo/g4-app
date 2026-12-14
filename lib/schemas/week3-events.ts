// owner C | Event API contract. E owns the content of AI proposals.
import { z } from "zod";
import { id } from "./common";
import { DisputeEntry, TaEmailSetup } from "./week2-coordination";
export const EventAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim") }),
  z.object({ action: z.literal("start_end") }),
  z.object({ action: z.literal("vote_end"), choice: z.enum(["yes", "no"]) }),
  z.object({ action: z.literal("vote_proposal"), choice: z.string().min(1).max(200), version: z.number().int().positive().max(2147483647) }),
]);
export const EventProposal = z.object({ id: z.string().min(1).max(200) }).passthrough();
export const Week3Event = z.object({
  id, projectId: id, taskId: id, type: z.enum(["help", "coordination"]), reason: z.string(),
  involvedMemberIds: z.array(id), coordinatorId: id.nullable(),
  status: z.enum(["open", "coordinating", "resolved", "emailed"]), severity: z.enum(["orange", "red"]),
  startedAt: z.string(), redAt: z.string().nullable(), resolvedAt: z.string().nullable(), emailedAt: z.string().nullable(), expiresAt: z.string().nullable(),
  endVoteStartedBy: id.nullable(), endVoteStartedAt: z.string().nullable(),
  aiSummary: z.string().nullable(), aiProposals: z.array(EventProposal), proposalVersion: z.number().int().nonnegative(),
  adoptedProposalId: z.string().nullable(), adoptedDraftId: id.nullable(),
  /** 方案過半採用的時間（D 12/13：聊天室裡標出選了哪個方案） */
  adoptedAt: z.string().nullable(),
});
export type Week3Event = z.infer<typeof Week3Event>;
export const Week3EventDetail = z.object({ event: Week3Event, channelId: id.nullable(), memberCount: z.number().int(), needed: z.number().int(),
  endVote: z.object({ yes: z.number(), no: z.number(), passed: z.boolean(), needed: z.number() }).nullable(),
  proposalVote: z.object({ counts: z.record(z.string(), z.number()), needed: z.number(), adoptedId: z.string().nullable() }),
  myEndVote: z.enum(["yes", "no"]).nullable(), myProposalVote: z.string().nullable(),
  canSubmit: z.boolean(),
  // 12/14：兩次質疑的回報與疑問（只有 disputed 有）、逾時能不能寄信給助教
  dispute: z.array(DisputeEntry).optional(), taEmail: TaEmailSetup.optional(),
});
export type Week3EventDetail = z.infer<typeof Week3EventDetail>;
