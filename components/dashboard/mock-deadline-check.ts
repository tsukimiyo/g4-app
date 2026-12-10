// Explicit Mock-only UI scenario; not the production scheduler.
import type { DashboardTask } from "./dashboard-model";
const key = "g4-app:demo:deadline-check-preview";
export function enableMockDeadlineCheck(taskId: string) {
  sessionStorage.setItem(key, taskId);
}
export function clearMockDeadlineCheck(taskId?: string) {
  if (taskId === undefined || sessionStorage.getItem(key) === taskId)
    sessionStorage.removeItem(key);
}
export function mockDeadlineCheck<T extends DashboardTask>(task: T, now = new Date()): T {
  if (task.progress === 100 || sessionStorage.getItem(key) !== task.id) return task;
  const due = Date.parse(`${task.deadline}T21:00:00+08:00`) - 86_400_000;
  return {
    ...task,
    reportEveryDays: task.reportEveryDays ?? 1,
    nextReportAt: new Date(due).toISOString(),
    reportOverdue: due <= now.getTime(),
    deadlineCheck: true,
    noteRequired: true,
  };
}
