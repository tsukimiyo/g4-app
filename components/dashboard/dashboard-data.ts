// owner: A | Read-only dashboard adapter. No notification or schedule assumptions.
import { createClient } from "@/lib/supabase/client";
import { id } from "@/lib/schemas/common";
import { MyTasksResult } from "@/lib/schemas/week2-chat";
import { loadMilestones, isMilestoneDemo } from "@/components/milestone/milestone-data";
import { loadMockWeek2Active } from "@/components/division/week2-mock-division";
import { projectTasks, sortDashboardTasks, type DashboardTask } from "./dashboard-model";
import {
  NotificationList,
  MarkNotificationsReadResult,
  type Notification,
} from "@/lib/schemas/week2-notifications";
import { ReviewInbox } from "@/lib/schemas/week2-reviews";
import { CoordinationList, type CoordinationEvent } from "@/lib/schemas/week2-coordination";
import { pendingQuestions } from "@/components/review/question-read";
import { buildCoordinationEvents, type CoordinationTask } from "@/lib/reviews/coordination";
import { mockDeadlineCheck } from "./mock-deadline-check";
import { loadDashboardHelp, type DashboardHelp } from "@/components/help/help-data";
import mockMembers from "@/mocks/members.json";

export type DashboardData = {
  title: string;
  help?: DashboardHelp;
  helpError?: string;
  tasks: DashboardTask[];
  notifications?: Notification[];
  inbox?: ReviewInbox;
  /** 「需要協調」事件（全組） */
  coordination?: CoordinationEvent[];
  /** 全組 Mock 任務，僅供求助事件呈現。 */
  mockHelpTasks?: CoordinationTask[];
};
export const demoMembers = mockMembers.members;

export async function loadDashboard(
  pid: string,
  demoMemberId: string,
  includeInbox = true,
): Promise<DashboardData> {
  if (isMilestoneDemo(pid)) {
    const data = await loadMilestones(pid);
    const tasks = data.tasks.filter((task) => task.assigneeIds.includes(demoMemberId));
    const mapped = tasks.map((task) => {
      const milestone = data.milestones.find((item) => item.id === task.milestoneId);
      // Existing mock active snapshot holds the same frequency used by the frequency page.
      const draft = loadMockWeek2Active(task.milestoneId).draft;
      const stored = draft.tasks.find((item) => item.taskId === task.id);
      return {
        ...task,
        milestoneName: milestone?.name ?? null,
        reportEveryDays: stored?.reportEveryDays ?? null,
      };
    });
    const now = new Date();
    const taskMap = new Map<string, CoordinationTask>(
      data.tasks.map((task) => [
        task.id,
        {
          id: task.id,
          title: task.title,
          progress: task.progress,
          milestoneId: task.milestoneId,
          milestoneName: data.milestones.find((m) => m.id === task.milestoneId)?.name ?? "",
          assignees: task.assigneeIds.map((memberId) => ({
            memberId,
            displayName: data.members.find((m) => m.id === memberId)?.displayName ?? "組員",
          })),
        },
      ]),
    );
    const passed = data.tasks.flatMap((task) => {
      const startedAt = Date.parse(`${task.deadline}T00:00:00+08:00`) + 86_400_000;
      return task.progress < 100 && startedAt <= now.getTime()
        ? [
            {
              taskId: task.id,
              key: `deadline_passed:${task.id}`,
              reason: "deadline_passed" as const,
              startedAt,
            },
          ]
        : [];
    });
    return {
      title: "多媒體人機互動",
      tasks: sortDashboardTasks(mapped.map((task) => mockDeadlineCheck(task, now))),
      coordination: buildCoordinationEvents([], new Set(), taskMap, now, passed),
      mockHelpTasks: [...taskMap.values()],
    };
  }
  if (!id.safeParse(pid).success) throw new Error("專題識別碼不正確。");
  const db = createClient();
  const {
    data: { user },
    error: authError,
  } = await db.auth.getUser();
  if (authError || !user) throw new Error("請先登入。");
  const { data: project, error } = await db
    .from("projects")
    .select("id, title")
    .eq("id", pid)
    .maybeSingle();
  if (error || !project) throw new Error("無法讀取專題，請確認組員權限。");
  const [response, notifications, inbox, coordination, help] = await Promise.all([
    fetch("/api/tasks/mine", { cache: "no-store" }),
    includeInbox
      ? fetch(`/api/notifications?projectId=${encodeURIComponent(pid)}&limit=100`, {
          cache: "no-store",
        })
      : null,
    includeInbox
      ? fetch(`/api/projects/${encodeURIComponent(pid)}/reviews`, { cache: "no-store" })
      : null,
    includeInbox
      ? fetch(`/api/projects/${encodeURIComponent(pid)}/coordination`, { cache: "no-store" })
      : null,
    includeInbox
      ? loadDashboardHelp(pid)
          .then((help) => ({ help, helpError: undefined }))
          .catch((err: unknown) => ({
            help: undefined,
            helpError: err instanceof Error ? err.message : "無法讀取求助",
          }))
      : null,
  ]);
  if (!response.ok) throw new Error("無法讀取我的任務，請重新整理。");
  const result = MyTasksResult.parse(await response.json());
  if (
    (notifications && !notifications.ok) ||
    (inbox && !inbox.ok) ||
    (coordination && !coordination.ok)
  )
    throw new Error("無法讀取待處理事項，請重新整理。");
  const noticeRows = notifications
    ? NotificationList.parse(await notifications.json()).notifications
    : [];
  const reviewInbox = inbox ? ReviewInbox.parse(await inbox.json()) : undefined;
  const events = coordination ? CoordinationList.parse(await coordination.json()).events : [];
  return {
    title: project.title,
    ...help,
    tasks: sortDashboardTasks(projectTasks(result.tasks, pid)),
    notifications: noticeRows,
    coordination: events,
    inbox: reviewInbox
      ? {
          ...reviewInbox,
          questions: pendingQuestions(pid, user.id, reviewInbox.questions, noticeRows),
        }
      : undefined,
  };
}

export async function markDashboardRead(notificationId: string) {
  const response = await fetch("/api/notifications/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: [notificationId] }),
  });
  if (!response.ok) throw new Error("無法標記已讀，請再試一次。");
  return MarkNotificationsReadResult.parse(await response.json());
}
