// owner: C | Shared proposal for A/D. D owns period scheduling and review actions.
import { z } from "zod";
import { id } from "./common";

export const CheckinProgress = z.union([
  z.literal(0), z.literal(10), z.literal(25), z.literal(50),
  z.literal(75), z.literal(90), z.literal(100),
]);
export const SubmitCheckinInput = z.object({
  taskId: id,
  progress: CheckinProgress,
  kind: z.enum(["routine", "free"]),
  note: z.string().trim().max(500).nullable().optional(),
  requestId: id.optional(),
}).strict();
export type SubmitCheckinInput = z.infer<typeof SubmitCheckinInput>;
