// 任務的回報紀錄與下次回報（12/19 組上決議：分工表顯示「下次回報」、查看回報紀錄）。owner：D
// 只能在 API 權限檢查之後呼叫（用 admin client 讀）。時間都加回時光機快轉量，畫面直接顯示。
import "server-only";
import { filledPeriods, scheduleTask } from "@/lib/reviews/reminders";
import { nextReportAt } from "@/lib/rules/report-schedule";
import type { ReportHistoryEntry, ReportScheduleItem } from "@/lib/schemas/week4-report-history";
import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

/** 時間點加上快轉量（與 components/time-machine/display-time.ts 的 shiftIso 一致） */
export function shiftIso(iso: string, shiftMinutes: number): string {
  return shiftMinutes ? new Date(Date.parse(iso) + shiftMinutes * MINUTE_MS).toISOString() : iso;
}

/** 日期加上快轉滿幾天（與 shiftDate 一致） */
export function shiftYmd(ymd: string, shiftMinutes: number): string {
  const days = Math.floor(shiftMinutes / DAY_MINUTES);
  if (!days) return ymd;
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * DAY_MINUTES * MINUTE_MS)
    .toISOString()
    .slice(0, 10);
}

export const SCHEDULE_COLUMNS =
  "id, report_every_days, report_time, report_anchor_at, created_at, deadline, progress, projects!tasks_project_id_fkey(time_shift_minutes), milestones!tasks_milestone_project_fkey(start_date, end_date)";

/** 這些任務的下次回報 */
export async function loadReportSchedule(
  db: Db,
  taskIds: readonly string[],
  now: number,
): Promise<ReportScheduleItem[]> {
  if (taskIds.length === 0) return [];
  const rows = [];
  for (let i = 0; i < taskIds.length; i += 100) {
    const r = await db
      .from("tasks")
      .select(SCHEDULE_COLUMNS)
      .in("id", taskIds.slice(i, i + 100));
    if (r.error) throw r.error;
    rows.push(...(r.data ?? []));
  }
  const filled = await filledPeriods(db, taskIds, now);
  return rows.map((row) => {
    const shift = row.projects?.time_shift_minutes ?? 0;
    const next = nextReportAt(scheduleTask(row), now, filled.get(row.id) ?? new Set());
    return {
      taskId: row.id,
      nextReportAt: next ? shiftIso(new Date(next.dueAt).toISOString(), shift) : null,
      reportOverdue: next?.overdue ?? false,
    };
  });
}

/** 一個任務的全部回報（新的在前），每筆附上收到的中立疑問 */
export async function loadReportHistory(
  db: Db,
  taskId: string,
  shiftMinutes: number,
): Promise<ReportHistoryEntry[]> {
  const checkins = await db
    .from("checkins")
    .select("id, member_id, progress, note, kind, created_at, members(display_name, color)")
    .eq("task_id", taskId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(500);
  if (checkins.error) throw checkins.error;
  const ids = (checkins.data ?? []).map((c) => c.id);
  const questions = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += 100) {
    const r = await db
      .from("reviews")
      .select("checkin_id, neutral_question, reviewed_at")
      .in("checkin_id", ids.slice(i, i + 100))
      .eq("result", "question")
      .not("neutral_question", "is", null)
      .order("reviewed_at");
    if (r.error) throw r.error;
    for (const q of r.data ?? []) {
      if (!q.neutral_question) continue;
      questions.set(q.checkin_id, [...(questions.get(q.checkin_id) ?? []), q.neutral_question]);
    }
  }
  return (checkins.data ?? []).map((c) => ({
    id: c.id,
    memberId: c.member_id,
    memberName: c.members?.display_name ?? "已退出的組員",
    memberColor: c.members?.color ?? "",
    progress: c.progress,
    note: c.note,
    kind: c.kind as ReportHistoryEntry["kind"],
    createdAt: shiftIso(c.created_at, shiftMinutes),
    questions: questions.get(c.id) ?? [],
  }));
}
