// owner: D | 讀出一個 Milestone 生效中的任務與負責人（給 task-changes.ts 比對變動前後）
import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Assignments } from "./task-changes";

type Db = ReturnType<typeof createAdminClient>;

export async function loadAssignments(db: Db, milestoneId: string): Promise<Assignments> {
  const { data, error } = await db
    .from("tasks")
    .select(
      "id, title, deadline, division_drafts!tasks_draft_id_fkey!inner(status), task_assignees(member_id)",
    )
    .eq("milestone_id", milestoneId)
    .eq("division_drafts.status", "active");
  if (error) throw error;
  const map: Assignments = new Map();
  for (const task of data ?? []) {
    for (const { member_id: memberId } of task.task_assignees) {
      const mine = map.get(memberId) ?? new Map();
      mine.set(task.id, { title: task.title, deadline: task.deadline });
      map.set(memberId, mine);
    }
  }
  return map;
}
