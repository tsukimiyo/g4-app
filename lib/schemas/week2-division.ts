// owner C | Week 2 division API contract; coordinate with A/D/E.
import { z } from "zod";
import { id } from "./common";
import { DivisionDraft, DivisionWarning, DivisionWarningCode } from "./division";
import { UpdateDraftInput } from "./api";

const revision = z.iso.datetime({ offset: true });
export const OpenWeek2DraftInput = z.object({ milestoneId: id, lockToken: id });
export const SubmitWeek2DraftInput = z.object({ lockToken: id, expectedUpdatedAt: revision });
export const UpdateWeek2DraftInput = UpdateDraftInput.extend(SubmitWeek2DraftInput.shape);
export const Week2Draft = DivisionDraft.extend({ milestoneId: id, updatedAt: revision });
export const Week2DraftWarning = DivisionWarning.extend({
  code: z.union([DivisionWarningCode, z.literal("DEADLINE_BEFORE_MILESTONE")]),
});
export const Week2DraftWithWarnings = z.object({ draft: Week2Draft, warnings: z.array(Week2DraftWarning) });
export const Week2SubmitResult = z.object({ status: z.literal("active"), draftId: id, milestoneId: id, taskCount: z.number().int().nonnegative() });
export type Week2Draft = z.infer<typeof Week2Draft>;
export type Week2DraftWithWarnings = z.infer<typeof Week2DraftWithWarnings>;
export type Week2DraftWarning = z.infer<typeof Week2DraftWarning>;
export type Week2SubmitResult = z.infer<typeof Week2SubmitResult>;
