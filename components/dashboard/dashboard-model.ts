// owner: A | Presentation only; scheduling remains owned by D.
import type { MyTask } from "@/lib/schemas/week2-chat";
import { timeLabel } from "@/lib/format-time";
import { daysBetween } from "@/lib/time";

export type DashboardTask = Pick<
  MyTask,
  | "id"
  | "title"
  | "milestoneId"
  | "milestoneName"
  | "deadline"
  | "progress"
  | "reportEveryDays"
  | "nextReportAt"
  | "reportOverdue"
>;

export function projectTasks(tasks: readonly MyTask[], pid: string): MyTask[] {
  return tasks.filter((task) => task.projectId === pid && task.milestoneId !== null);
}

export function sortDashboardTasks<T extends DashboardTask>(tasks: readonly T[]): T[] {
  return [...tasks].sort(
    (a, b) =>
      Number(a.progress === 100) - Number(b.progress === 100) ||
      a.deadline.localeCompare(b.deadline) ||
      a.id.localeCompare(b.id),
  );
}

export function deadlineLabel(task: DashboardTask, today: string): string {
  const date = `${Number(task.deadline.slice(5, 7))}/${Number(task.deadline.slice(8, 10))}`;
  if (task.progress === 100) return `截止 ${date}`;
  const remaining = daysBetween(today, task.deadline);
  if (remaining === 0) return "今天截止";
  if (remaining < 0) return `逾期 ${-remaining} 天`;
  return `截止 ${date}`;
}

export function nextReportLabel(task: DashboardTask, now = new Date()): string {
  if (task.progress === 100) return "已完工";
  if (task.nextReportAt && Number.isFinite(Date.parse(task.nextReportAt))) {
    return timeLabel(task.nextReportAt, now);
  }
  return task.reportEveryDays === null ? "尚未設定" : "待排程";
}
