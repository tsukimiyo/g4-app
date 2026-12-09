// owner: D | 從檢查紀錄算出「需要協調」事件（純函式；資料由 /api/projects/[pid]/coordination 讀取）
// Week 2 還沒有事件表與「我來協調」：任務完工或不再生效時事件就消失（Week 3 改成真正的事件狀態）。
import {
  COORDINATION_WINDOW_HOURS,
  type CoordinationEvent,
  type CoordinationReason,
} from "@/lib/schemas/week2-coordination";

export type CoordinationReview = {
  checkinId: string;
  round: number;
  reviewedAt: string | null;
  recheckDueAt: string | null;
  taskId: string;
};
export type CoordinationTask = {
  id: string;
  title: string;
  progress: number;
  milestoneId: string;
  milestoneName: string;
  assignees: { memberId: string; displayName: string }[];
};

const HOUR = 3_600_000;

/**
 * reviews：已有疑問（result = question）的「分配檢查」紀錄
 * rechecked：已經有重新回報的原回報 id
 * tasks：生效中的任務（不在裡面的＝已經不是生效分工，不顯示）
 * 同一項任務只留最新的一件事件。
 */
export function buildCoordinationEvents(
  reviews: readonly CoordinationReview[],
  rechecked: ReadonlySet<string>,
  tasks: ReadonlyMap<string, CoordinationTask>,
  now: Date,
  /**
   * 不是從檢查紀錄來的事件：
   * - report_missed：一直沒補回報（startedAt＝截止 + 26 小時；判斷見 report-schedule 的 missedReportPeriod）
   * - check_missed：截止前檢查沒回報（startedAt＝截止 + 12 小時）
   * - deadline_passed：任務截止日已過還沒完工（startedAt＝截止日隔天 00:00）
   */
  otherEvents: readonly {
    taskId: string;
    key: string;
    reason: "report_missed" | "deadline_passed" | "check_missed";
    startedAt: number;
  }[] = [],
): CoordinationEvent[] {
  const latest = new Map<string, CoordinationEvent>();
  const keep = (taskId: string, key: string, reason: CoordinationReason, start: number) => {
    const task = tasks.get(taskId);
    if (!task || task.progress >= 100) return;
    const prev = latest.get(task.id);
    if (prev && Date.parse(prev.startedAt) >= start) return;
    latest.set(task.id, {
      key,
      reason,
      taskId: task.id,
      taskTitle: task.title,
      milestoneId: task.milestoneId,
      milestoneName: task.milestoneName,
      assignees: task.assignees,
      startedAt: new Date(start).toISOString(),
      deadlineAt: new Date(start + COORDINATION_WINDOW_HOURS * HOUR).toISOString(),
    });
  };
  for (const e of otherEvents) keep(e.taskId, e.key, e.reason, e.startedAt);
  for (const r of reviews) {
    let reason: CoordinationReason;
    let startedAt: string | null;
    if (r.round === 2) {
      reason = "disputed";
      startedAt = r.reviewedAt;
    } else {
      if (!r.recheckDueAt || Date.parse(r.recheckDueAt) > now.getTime()) continue;
      if (rechecked.has(r.checkinId)) continue;
      reason = "missed";
      startedAt = r.recheckDueAt;
    }
    if (!startedAt) continue;
    keep(r.taskId, `${reason}:${r.checkinId}`, reason, Date.parse(startedAt));
  }
  return [...latest.values()].sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt));
}
