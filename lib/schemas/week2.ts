// owner: C | Week 2 common API contracts. Coordinate changes with A/B/D.
import { z } from "zod";
import { id } from "./common";

const fields = z.object({
  name: z.string().trim().min(1).max(60),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
});
export const CreateMilestoneInput = fields.refine((v) => v.startDate <= v.endDate, {
  path: ["endDate"], message: "截止日不得早於開始日",
});
export type CreateMilestoneInput = z.infer<typeof CreateMilestoneInput>;
export const UpdateMilestoneInput = fields.partial().refine(
  (v) => Object.keys(v).length > 0 && (!v.startDate || !v.endDate || v.startDate <= v.endDate),
  { message: "至少修改一個欄位，且截止日不得早於開始日" },
);
export type UpdateMilestoneInput = z.infer<typeof UpdateMilestoneInput>;
export const Milestone = fields.extend({
  id, projectId: id, createdBy: id, createdAt: z.string(), updatedAt: z.string(),
});
export type Milestone = z.infer<typeof Milestone>;
export const RenewMilestoneLockInput = z.object({ lockToken: id, idleMs: z.number().int().min(0).max(119999) });
export type RenewMilestoneLockInput = z.infer<typeof RenewMilestoneLockInput>;
export const ReleaseMilestoneLockInput = z.object({ lockToken: id });
export type ReleaseMilestoneLockInput = z.infer<typeof ReleaseMilestoneLockInput>;
export const MilestoneLeaseResult = z.discriminatedUnion("state", [
  z.object({ state: z.literal("held"), milestoneId: id, lockedBy: id, lockToken: id, expiresAt: z.string() }),
  z.object({ state: z.literal("blocked"), lockedBy: id, editorName: z.string(), expiresAt: z.string() }),
  z.object({ state: z.literal("released") }),
  z.object({ state: z.literal("lost") }),
]);
export type MilestoneLeaseResult = z.infer<typeof MilestoneLeaseResult>;
export const SaveProfileInput = z.object({
  displayName: z.string().trim().min(1).max(20),
  avatarColor: z.string().trim().min(1).max(40),
});
export type SaveProfileInput = z.infer<typeof SaveProfileInput>;
export const Profile = SaveProfileInput.extend({ userId: id, createdAt: z.string(), updatedAt: z.string() });
export type Profile = z.infer<typeof Profile>;
