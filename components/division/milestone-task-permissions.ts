// owner: A | UI editing and deletion policy; server must independently enforce at activation.
import type { DraftTask } from "@/lib/schemas/division";

export function canDeleteMilestoneTask(
  task: Pick<DraftTask, "taskId">,
  active: readonly { id: string; progress: number }[],
): boolean {
  if (task.taskId === null) return true;
  return active.find((item) => item.id === task.taskId)?.progress === 0;
}

// 12/14 組上決議：Milestone 結束之前，完工的任務沒有例外（一樣可以改）；結束之後才鎖住。
/** 兩個日期都是 YYYY-MM-DD；結束日當天還沒結束 */
export function isMilestoneEnded(endDate: string, today: string): boolean {
  return today > endDate;
}

// New tasks use progress 0; unknown active progress must not grant edit access.
export function isMilestoneTaskReadOnly(
  progress: number | undefined,
  milestoneEnded: boolean,
): boolean {
  return progress === undefined || (progress === 100 && milestoneEnded);
}

// After the milestone ended, restore completed task deadlines even when an older draft saved
// an invalid date. In-progress tasks must remain editable.
export function preserveCompletedDeadlines(
  tasks: readonly DraftTask[],
  active: readonly { id: string; progress: number; deadline: string }[],
  milestoneEnded: boolean,
): DraftTask[] {
  if (!milestoneEnded) return [...tasks];
  const completed = new Map(
    active.filter((item) => item.progress === 100).map((item) => [item.id, item.deadline]),
  );
  return tasks.map((task) => {
    const deadline = task.taskId === null ? undefined : completed.get(task.taskId);
    return deadline !== undefined && task.deadline !== deadline ? { ...task, deadline } : task;
  });
}
