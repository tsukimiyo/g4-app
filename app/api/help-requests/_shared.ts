// owner: C | Shared response mapping and RPC errors for help routes.
import { z } from "zod";
import { ApiError } from "@/lib/api/http";
import { EVENT_WINDOW_MS } from "@/lib/rules/event-rules";
import { id } from "@/lib/schemas/common";
import { HelpAnswer, HelpGroup, HelpMutationResult, HelpStatus } from "@/lib/schemas/week3-help";

const GroupRow = z.object({
  id,
  project_id: id,
  task_id: id,
  requester_id: id,
  content: z.string(),
  status: HelpStatus,
  asked_at: z.string(),
  closed_at: z.string().nullable(),
  event_id: id.nullable(),
  my_response: HelpAnswer.nullable().optional(),
});

export function mapHelpGroup(raw: unknown): HelpGroup {
  const g = GroupRow.parse(raw);
  return HelpGroup.parse({
    id: g.id, projectId: g.project_id, taskId: g.task_id, requesterId: g.requester_id,
    content: g.content, status: g.status, askedAt: g.asked_at,
    expiresAt: new Date(Date.parse(g.asked_at) + EVENT_WINDOW_MS).toISOString(),
    closedAt: g.closed_at, eventId: g.event_id,
  });
}

export function mapHelpMutation(raw: unknown) {
  const g = GroupRow.parse(raw);
  return HelpMutationResult.parse({ request: mapHelpGroup(g), myResponse: g.my_response ?? null });
}

export function helpRpcError(error: { message: string }): never {
  switch (error.message) {
    case "TASK_NOT_FOUND": throw new ApiError(404, error.message, "找不到這項任務");
    case "PROJECT_NOT_FOUND": throw new ApiError(404, error.message, "找不到這個專題");
    case "HELP_NOT_FOUND": throw new ApiError(404, error.message, "找不到這筆求助邀請");
    case "NOT_MEMBER": throw new ApiError(403, error.message, "你不是這個專題的組員");
    case "NOT_ASSIGNEE": throw new ApiError(403, error.message, "你不是這項任務的負責人");
    case "TASK_INACTIVE": throw new ApiError(409, error.message, "此任務已不屬於生效分工");
    case "TASK_COMPLETED": throw new ApiError(409, error.message, "Milestone 已結束，這項任務已完工");
    case "REQUESTER_NOT_ASSIGNEE": throw new ApiError(409, error.message, "求助者已不是此任務的負責人");
    case "HELP_ALREADY_ASSIGNEE": throw new ApiError(409, error.message, "你已是此任務的負責人");
    case "HELP_ALREADY_RESPONDED": throw new ApiError(409, error.message, "你已回覆這筆求助");
    case "HELP_ACTION_INVALID":
    case "HELP_CONTENT_INVALID": throw new ApiError(400, "VALIDATION_FAILED", "求助內容或回覆不正確");
    default: throw error;
  }
}
