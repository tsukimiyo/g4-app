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
import mockMembers from "@/mocks/members.json";

export type DashboardData = {
  title: string;
  tasks: DashboardTask[];
  notifications?: Notification[];
  inbox?: ReviewInbox;
  /** 「需要協調」事件（全組） */
  coordination?: CoordinationEvent[];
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
    return { title: "多媒體人機互動", tasks: sortDashboardTasks(mapped) };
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
  const [response, notifications, inbox, coordination] = await Promise.all([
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
