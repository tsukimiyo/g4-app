// owner: A | UI editing and deletion policy; server must independently enforce at activation.
import type { DraftTask } from "@/lib/schemas/division";

export function canDeleteMilestoneTask(
  task: Pick<DraftTask, "taskId">,
  active: readonly { id: string; progress: number }[],
): boolean {
  if (task.taskId === null) return true;
  return active.find((item) => item.id === task.taskId)?.progress === 0;
}

// New tasks use progress 0; unknown active progress must not grant edit access.
export function isMilestoneTaskReadOnly(progress: number | undefined): boolean {
  return progress === undefined || progress === 100;
}

// Restore completed task deadlines even when an older draft saved an invalid date.
// In-progress tasks must remain editable.
export function preserveCompletedDeadlines(
  tasks: readonly DraftTask[],
  active: readonly { id: string; progress: number; deadline: string }[],
): DraftTask[] {
  const completed = new Map(
    active.filter((item) => item.progress === 100).map((item) => [item.id, item.deadline]),
  );
  return tasks.map((task) => {
    const deadline = task.taskId === null ? undefined : completed.get(task.taskId);
    return deadline !== undefined && task.deadline !== deadline ? { ...task, deadline } : task;
  });
}
