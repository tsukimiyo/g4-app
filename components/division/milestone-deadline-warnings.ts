// owner: A | Preserve historical deadlines of currently active milestone tasks.
import type { DraftTask } from "@/lib/schemas/division";
import type { Week2DraftWarning } from "@/lib/schemas/week2-division";

export type ActiveDeadline = { id: string; deadline: string; progress: number };
type DeadlineTask = Pick<DraftTask, "key" | "taskId" | "title" | "deadline">;

export function classifyMilestoneWarnings(
  tasks: readonly DeadlineTask[],
  active: readonly ActiveDeadline[],
  rawWarnings: readonly Week2DraftWarning[],
) {
  const byId = new Map(active.map((task) => [task.id, task]));
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  const warnings: Week2DraftWarning[] = [];
  const overdue: DeadlineTask[] = [];
  for (const warning of rawWarnings) {
    const task = warning.taskKey ? byKey.get(warning.taskKey) : undefined;
    const original = task?.taskId ? byId.get(task.taskId) : undefined;
    if (
      warning.code === "DEADLINE_PAST" &&
      task &&
      original &&
      task.deadline === original.deadline
    ) {
      if (original.progress !== 100) overdue.push(task);
      continue;
    }
    warnings.push(warning);
  }
  return { warnings, overdue };
}
