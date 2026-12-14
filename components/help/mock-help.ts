// owner: A | Session-only help preview. No production API or scheduling writes.
import {
  EVENT_WINDOW_MS,
  helpCandidates,
  helpOutcome,
  type HelpAnswer,
} from "@/lib/rules/event-rules";
import type { CoordinationEvent } from "@/lib/schemas/week2-coordination";
import type { CoordinationTask } from "@/lib/reviews/coordination";

export type MockHelpCoordinationEvent = Omit<CoordinationEvent, "reason"> & {
  reason: "help_unanswered";
};

export type MockHelpRequest = {
  id: string;
  taskId: string;
  milestoneId: string;
  taskTitle: string;
  milestoneName: string;
  requesterId: string;
  content: string;
  askedAt: number;
  answers: { memberId: string; answer: HelpAnswer; answeredAt: number | null }[];
};

const key = "g4-app:demo:help-requests";

export function readMockHelp(): MockHelpRequest[] {
  return JSON.parse(sessionStorage.getItem(key) ?? "[]") as MockHelpRequest[];
}

export function mockHelpOutcome(request: MockHelpRequest, now = Date.now()) {
  return helpOutcome({ askedAt: request.askedAt, answers: request.answers, now });
}

export function createMockHelp(input: {
  taskId: string;
  milestoneId: string;
  taskTitle: string;
  milestoneName: string;
  requesterId: string;
  content: string;
  memberIds: readonly string[];
  assigneeIds: readonly string[];
  now?: number;
}): MockHelpRequest {
  const now = input.now ?? Date.now();
  const content = input.content.trim();
  if (!content || content.length > 500) throw new Error("請填寫 1–500 字的求助內容。");
  if (!input.assigneeIds.includes(input.requesterId)) throw new Error("只有任務負責人可以求助。");
  const requests = readMockHelp();
  if (
    requests.some(
      (r) =>
        r.taskId === input.taskId &&
        (r.requesterId === input.requesterId || mockHelpOutcome(r, now).kind === "waiting"),
    )
  ) {
    throw new Error("此任務已有求助紀錄。");
  }
  const request: MockHelpRequest = {
    id: crypto.randomUUID(),
    taskId: input.taskId,
    milestoneId: input.milestoneId,
    taskTitle: input.taskTitle,
    milestoneName: input.milestoneName,
    requesterId: input.requesterId,
    content,
    askedAt: now,
    answers: helpCandidates(input).map((memberId) => ({
      memberId,
      answer: "pending",
      answeredAt: null,
    })),
  };
  sessionStorage.setItem(key, JSON.stringify([...requests, request]));
  return request;
}

export function replyMockHelp(
  requestId: string,
  memberId: string,
  answer: Exclude<HelpAnswer, "pending">,
  join: (request: MockHelpRequest, memberId: string) => void,
  now = Date.now(),
) {
  const requests = readMockHelp();
  const request = requests.find((r) => r.id === requestId);
  if (!request || now >= request.askedAt + EVENT_WINDOW_MS || mockHelpOutcome(request, now).kind === "to_coordination")
    throw new Error("此求助已結束。");
  const row = request.answers.find((a) => a.memberId === memberId);
  if (!row || row.answer !== "pending") throw new Error("沒有待回覆的求助。");
  if (answer === "accepted") join(request, memberId);
  const next = {
    ...request,
    answers: request.answers.map((a) =>
      a.memberId === memberId ? { ...a, answer, answeredAt: now } : a,
    ),
  };
  sessionStorage.setItem(key, JSON.stringify(requests.map((r) => (r.id === requestId ? next : r))));
}

export function clearMockHelp() {
  sessionStorage.removeItem(key);
}

/** Mock only: derive one stable event per failed request, visible to the entire project. */
export function mockHelpCoordinationEvents(
  requests: readonly MockHelpRequest[],
  tasks: readonly CoordinationTask[],
  now: number,
  shiftMinutes = 0,
): MockHelpCoordinationEvent[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const shiftMs = shiftMinutes * 60_000;
  return requests.flatMap((request) => {
    const outcome = mockHelpOutcome(request, now);
    const task = byId.get(request.taskId);
    if (outcome.kind !== "to_coordination" || !task || task.progress >= 100) return [];
    return [
      {
        key: `help:${request.id}`,
        reason: "help_unanswered" as const,
        taskId: task.id,
        taskTitle: task.title,
        milestoneId: task.milestoneId,
        milestoneName: task.milestoneName,
        assignees: task.assignees,
        startedAt: new Date(outcome.at + shiftMs).toISOString(),
        deadlineAt: new Date(outcome.at + EVENT_WINDOW_MS + shiftMs).toISOString(),
      },
    ];
  });
}
