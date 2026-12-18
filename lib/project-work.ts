// 伺服器端讀取一個專題目前生效的任務（Week 2：每個 milestone 各有一份生效的分工）。owner：B
import "server-only";
import type { createClient } from "@/lib/supabase/server";

export type ActiveTask = {
  /** 12/19（D）：貢獻表依里程碑分組、標示未完工用 */
  taskId: string;
  title: string;
  progress: number;
  milestoneId: string | null;
  assignees: { memberId: string; part: string | null }[];
};

/** 讀取失敗回傳 null */
export async function loadActiveTasks(
  db: Awaited<ReturnType<typeof createClient>>,
  pid: string,
): Promise<ActiveTask[] | null> {
  // 正式任務一律依 active draft 篩選：被新版取代的任務會留作歷史紀錄
  const drafts = await db
    .from("division_drafts")
    .select("id")
    .eq("project_id", pid)
    .eq("status", "active");
  if (drafts.error) return null;
  if (drafts.data.length === 0) return [];

  const tasks = await db
    .from("tasks")
    .select("id, title, progress, milestone_id, task_assignees(member_id, part)")
    .eq("project_id", pid)
    .in(
      "draft_id",
      drafts.data.map((d) => d.id),
    )
    .order("deadline")
    .order("id");
  if (tasks.error) return null;
  return tasks.data.map((t) => ({
    taskId: t.id,
    title: t.title,
    progress: t.progress,
    milestoneId: t.milestone_id,
    assignees: t.task_assignees.map((a) => ({ memberId: a.member_id, part: a.part })),
  }));
}
