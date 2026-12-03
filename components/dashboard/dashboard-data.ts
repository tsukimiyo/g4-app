// owner: A | Read-only dashboard adapter. No notification or schedule assumptions.
import { createClient } from "@/lib/supabase/client";
import { id } from "@/lib/schemas/common";
import { MyTasksResult } from "@/lib/schemas/week2-chat";
import { loadMilestones, isMilestoneDemo } from "@/components/milestone/milestone-data";
import { loadMockWeek2Active } from "@/components/division/week2-mock-division";
import { projectTasks, sortDashboardTasks, type DashboardTask } from "./dashboard-model";
import mockMembers from "@/mocks/members.json";

export type DashboardData = { title: string; tasks: DashboardTask[] };
export const demoMembers = mockMembers.members;

export async function loadDashboard(pid: string, demoMemberId: string): Promise<DashboardData> {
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
  const response = await fetch("/api/tasks/mine", { cache: "no-store" });
  if (!response.ok) throw new Error("無法讀取我的任務，請重新整理。");
  const result = MyTasksResult.parse(await response.json());
  return { title: project.title, tasks: sortDashboardTasks(projectTasks(result.tasks, pid)) };
}
