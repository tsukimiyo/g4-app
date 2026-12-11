// owner: C | Week 3 help API contract for A/D.
import { z } from "zod";
import { id } from "./common";

export const CreateHelpInput = z.object({ content: z.string().trim().min(1).max(500) });
export const RespondHelpInput = z.object({ action: z.enum(["accept", "decline"]) });
export const HelpStatus = z.enum(["pending", "accepted", "coordinated"]);
export const HelpAnswer = z.enum(["pending", "accepted", "declined"]);
export const HelpGroup = z.object({
  id,
  projectId: id,
  taskId: id,
  requesterId: id,
  content: z.string(),
  status: HelpStatus,
  askedAt: z.string(),
  expiresAt: z.string(),
  closedAt: z.string().nullable(),
  eventId: id.nullable(),
});
export const HelpMutationResult = z.object({ request: HelpGroup, myResponse: HelpAnswer.nullable() });
export const HelpListItem = HelpGroup.extend({
  taskTitle: z.string(),
  requesterName: z.string(),
  invitationId: id.nullable(),
  myResponse: HelpAnswer.nullable(),
});
export const MyHelpResult = z.object({ sent: z.array(HelpListItem), received: z.array(HelpListItem) });
export type HelpGroup = z.infer<typeof HelpGroup>;
export type HelpMutationResult = z.infer<typeof HelpMutationResult>;
export type MyHelpResult = z.infer<typeof MyHelpResult>;
