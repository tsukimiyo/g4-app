// owner: A | Client adapter for C's Week 3 help contract.
import { getJson, postJson } from "@/lib/api-client";
import {
  CreateHelpInput,
  HelpMutationResult,
  MyHelpResult,
  RespondHelpInput,
} from "@/lib/schemas/week3-help";
import { loadMilestones } from "@/components/milestone/milestone-data";

export type LiveHelpItem = MyHelpResult["sent"][number];
export async function loadHelp(pid: string): Promise<MyHelpResult> {
  const result = MyHelpResult.parse(await getJson<unknown>("/api/help-requests/mine"));
  return {
    sent: result.sent.filter((r) => r.projectId === pid),
    received: result.received.filter((r) => r.projectId === pid),
  };
}
export async function createHelp(taskId: string, content: string) {
  return HelpMutationResult.parse(
    await postJson<unknown>(
      `/api/tasks/${encodeURIComponent(taskId)}/help-requests`,
      CreateHelpInput.parse({ content }),
    ),
  );
}
export async function respondHelp(invitationId: string, action: "accept" | "decline") {
  return HelpMutationResult.parse(
    await postJson<unknown>(
      `/api/help-requests/${encodeURIComponent(invitationId)}/respond`,
      RespondHelpInput.parse({ action }),
    ),
  );
}
export async function loadDashboardHelp(pid: string) {
  const [help, project] = await Promise.all([loadHelp(pid), loadMilestones(pid)]);
  return { ...help, project };
}
export type DashboardHelp = Awaited<ReturnType<typeof loadDashboardHelp>>;
export function canRespondToHelp(request: LiveHelpItem, now = Date.now()): boolean {
  return (request.status === "pending" || request.status === "accepted") &&
    request.myResponse === "pending" && !!request.invitationId && Date.parse(request.expiresAt) > now;
}
export function hasHelpRequest(help: MyHelpResult, taskId: string) {
  return (
    help.sent.some((r) => r.taskId === taskId) ||
    help.received.some((r) => r.taskId === taskId && canRespondToHelp(r))
  );
}
export function eventHref(pid: string, eventId: string) {
  return `/p/${encodeURIComponent(pid)}/events/${encodeURIComponent(eventId)}`;
}
