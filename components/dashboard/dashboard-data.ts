// owner: A | Read-only dashboard adapter. No notification or schedule assumptions.
import { browserUserId } from "@/lib/auth/browser-user";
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
import { DASHBOARD_PARTS, type DashboardPart } from "./dashboard-refresh";
import { todayInTaipei } from "@/lib/time";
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
  /** 只重新讀取一部分時要用的原始資料 */
  source?: { userId: string; inbox?: ReviewInbox };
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
        milestoneEnded: milestone ? todayInTaipei() > milestone.endDate : false,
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
  const userId = await browserUserId();
  if (!userId) throw new Error("請先登入。");
  const [project, parts] = await Promise.all([
    createClient().from("projects").select("id, title").eq("id", pid).maybeSingle(),
    loadDashboardParts(pid, includeInbox ? DASHBOARD_PARTS : ["tasks"]),
  ]);
  if (project.error || !project.data) throw new Error("無法讀取專題，請確認組員權限。");
  return applyDashboardParts(
    pid,
    {
      title: project.data.title,
      tasks: [],
      notifications: [],
      coordination: [],
      source: { userId },
    },
    parts,
  );
}

type LoadedParts = {
  tasks?: DashboardTask[];
  notifications?: Notification[];
  inbox?: ReviewInbox;
  coordination?: CoordinationEvent[];
  help?: { help?: DashboardHelp; helpError?: string };
};

async function readPart(url: string, failed: string): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(failed);
  return response.json();
}

/** 只讀取指定的部分；沒有指定的欄位不會出現在結果裡 */
export async function loadDashboardParts(
  pid: string,
  wanted: readonly DashboardPart[],
): Promise<LoadedParts> {
  const base = `/api/projects/${encodeURIComponent(pid)}`;
  const inboxFailed = "無法讀取待處理事項，請重新整理。";
  const out: LoadedParts = {};
  const loaders: Record<DashboardPart, () => Promise<void>> = {
    tasks: async () => {
      const body = await readPart("/api/tasks/mine", "無法讀取我的任務，請重新整理。");
      out.tasks = sortDashboardTasks(projectTasks(MyTasksResult.parse(body).tasks, pid));
    },
    notifications: async () => {
      const url = `/api/notifications?projectId=${encodeURIComponent(pid)}&limit=100`;
      out.notifications = NotificationList.parse(await readPart(url, inboxFailed)).notifications;
    },
    reviews: async () => {
      out.inbox = ReviewInbox.parse(await readPart(`${base}/reviews`, inboxFailed));
    },
    coordination: async () => {
      const body = await readPart(`${base}/coordination`, inboxFailed);
      out.coordination = CoordinationList.parse(body).events;
    },
    help: async () => {
      out.help = await loadDashboardHelp(pid).then(
        (help) => ({ help, helpError: undefined }),
        (err: unknown) => ({
          help: undefined,
          helpError: err instanceof Error ? err.message : "無法讀取求助",
        }),
      );
    },
  };
  await Promise.all(wanted.map((part) => loaders[part]()));
  return out;
}

/** 把重新讀取的部分放進目前的資料；疑問是否處理過要看通知與檢查兩邊，所以每次重新判斷 */
export function applyDashboardParts(
  pid: string,
  current: DashboardData,
  { inbox, help, ...rest }: LoadedParts,
): DashboardData {
  const next: DashboardData = { ...current, ...rest, ...help };
  if (!current.source) return next;
  const raw = inbox ?? current.source.inbox;
  return {
    ...next,
    source: { ...current.source, inbox: raw },
    inbox: raw && {
      ...raw,
      questions: pendingQuestions(
        pid,
        current.source.userId,
        raw.questions,
        next.notifications ?? [],
      ),
    },
  };
}

export async function markDashboardRead(notificationIds: readonly string[]) {
  const response = await fetch("/api/notifications/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: notificationIds }),
  });
  if (!response.ok) throw new Error("無法標記已讀，請再試一次。");
  return MarkNotificationsReadResult.parse(await response.json());
}
