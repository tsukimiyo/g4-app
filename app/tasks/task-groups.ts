// 任務一覽的分組：照專題分，最近要截止的專題排前面。owner：B
import { shortDate } from "@/lib/format-time";
import type { MyTask } from "@/lib/schemas/week2-chat";
import { daysBetween } from "@/lib/time";

export type TaskGroup = { projectId: string; projectTitle: string; tasks: MyTask[] };

/** 只列還沒完工的任務 */
export function groupOpenTasks(tasks: readonly MyTask[]): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  const open = tasks
    .filter((t) => t.progress !== 100)
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.id.localeCompare(b.id));
  for (const task of open) {
    const group = groups.get(task.projectId);
    if (group) group.tasks.push(task);
    else {
      groups.set(task.projectId, {
        projectId: task.projectId,
        projectTitle: task.projectTitle,
        tasks: [task],
      });
    }
  }
  return [...groups.values()];
}

/** 緊急程度：過期、今天、明天 = danger（紅）；3 天內 = warn（橘）；其他 = null */
export function deadlineUrgency(deadline: string, today: string): "danger" | "warn" | null {
  const days = daysBetween(today, deadline);
  if (days <= 1) return "danger";
  return days <= 3 ? "warn" : null;
}

/** 不能只靠顏色分辨，文字也要寫出還剩幾天 */
export function deadlineLabel(deadline: string, today: string): string {
  const days = daysBetween(today, deadline);
  if (days < 0) return `已過期 ${-days} 天`;
  if (days === 0) return "今天截止";
  if (days === 1) return "明天截止";
  return days <= 3 ? `剩 ${days} 天` : `截止 ${shortDate(deadline)}`;
}

/** 還沒完工的紅框任務 */
export function urgentTaskIds(tasks: readonly MyTask[], today: string): string[] {
  return tasks
    .filter((t) => t.progress !== 100 && deadlineUrgency(t.deadline, today) === "danger")
    .map((t) => t.id);
}
