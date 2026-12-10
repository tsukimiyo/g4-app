// owner: A | Report form helpers; scheduling and review assignment belong to D.
import { CheckinProgress } from "@/lib/schemas/week2-checkins";
import type { SubmitCheckinInput } from "@/lib/schemas/week2-checkins";
import type { DashboardTask } from "@/components/dashboard/dashboard-model";

export const REPORT_STEPS = [0, 10, 25, 50, 75, 90, 100] as const;
export function reportStepIndex(progress: number) {
  const parsed = CheckinProgress.safeParse(progress);
  if (!parsed.success) throw new Error("任務進度不正確。");
  return REPORT_STEPS.indexOf(parsed.data);
}
/** 12/9：不分例行／自由回報，一律算進目前這一期（requested 保留給舊連結） */
export function reportKind(task: DashboardTask, _requested?: string): SubmitCheckinInput["kind"] {
  return task.reportEveryDays !== null ? "routine" : "free";
}
export function requiresReportNote(task: DashboardTask, recheck = false): boolean {
  return recheck || task.noteRequired === true;
}
export function reportTitle(task: DashboardTask, recheck = false): string {
  if (recheck) return "重新回報";
  return task.noteRequired || task.deadlineCheck ? "截止前檢查" : "回報進度";
}
export function personalHref(pid: string, memberId = "") {
  return `/p/${encodeURIComponent(pid)}/personal${pid === "demo" && memberId ? `?member=${encodeURIComponent(memberId)}` : ""}`;
}
export function reportHref(pid: string, taskId: string, memberId = "", kind = "free") {
  const query = new URLSearchParams({ task: taskId, kind });
  if (pid === "demo" && memberId) query.set("member", memberId);
  return `/p/${encodeURIComponent(pid)}/report?${query}`;
}
