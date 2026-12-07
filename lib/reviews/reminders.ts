// owner: D | Week 2 scheduled reminders (spec-changes #37)
// /api/cron/tick（pg_cron 每 5 分鐘）與測試模式手動觸發共用。只能在權限檢查之後呼叫。
//
// 每次執行：
// 1. 補做還沒處理的檢查分配（送出回報時分配失敗的）
// 2. 例行回報：最近一期截止了還沒人回報 → 提醒負責人；超過 2 小時 → 再私下提醒一次
// 3. 被提出疑問後 2 天內沒有重新回報 → 通知全組
// 通知都有 dedupeKey，同一期重跑不會重複發。
import "server-only";
import { notifyMembers, notifyProject } from "@/lib/notifications/notify";
import { processPendingReviewJobs } from "@/lib/reviews/dispatch";
import { remindersDue, type ScheduleTask } from "@/lib/rules/report-schedule";
import type { createAdminClient } from "@/lib/supabase/admin";
import { toHm } from "@/lib/time";

type Db = ReturnType<typeof createAdminClient>;

const DAY_MS = 24 * 60 * 60 * 1000;
/** 最長的回報週期是 14 天，往前看 15 天就涵蓋「最近一期」 */
const PERIOD_LOOKBACK_MS = 15 * DAY_MS;
/** 錯過重新回報期限的通知只補發最近一週的，避免排程停掉一陣子後一次發一堆 */
const RECHECK_LOOKBACK_MS = 7 * DAY_MS;

export type ReminderPassResult = {
  reviewJobs: number;
  reportReminders: number;
  recheckMissed: number;
};

export async function runReminderPass(
  db: Db,
  { now = Date.now(), projectId }: { now?: number; projectId?: string } = {},
): Promise<ReminderPassResult> {
  const reviewJobs = await processPendingReviewJobs(db, { now, projectId });
  const reportReminders = await remindReports(db, now, projectId);
  const recheckMissed = await remindMissedRechecks(db, now, projectId);
  return { reviewJobs, reportReminders, recheckMissed };
}

export type TaskScheduleRow = {
  id: string;
  report_every_days: number | null;
  report_time: string;
  report_anchor_at: string | null;
  created_at: string;
  progress: number;
  /** 測試專題的時光機（select 時 embed projects(time_shift_minutes)） */
  projects?: { time_shift_minutes: number } | null;
};

export function scheduleTask(row: TaskScheduleRow): ScheduleTask {
  return {
    reportEveryDays: row.report_every_days,
    reportTime: toHm(row.report_time),
    anchorAt: row.report_anchor_at ?? row.created_at,
    progress: row.progress,
    shiftMs: (row.projects?.time_shift_minutes ?? 0) * 60_000,
  };
}

/** 這些任務最近已有人回報的期次（epoch ms） */
export async function filledPeriods(
  db: Db,
  taskIds: readonly string[],
  now: number,
): Promise<Map<string, Set<number>>> {
  const filled = new Map<string, Set<number>>();
  for (let i = 0; i < taskIds.length; i += 100) {
    const { data, error } = await db
      .from("checkins")
      .select("task_id, period")
      .in("task_id", taskIds.slice(i, i + 100))
      .eq("kind", "routine")
      .gte("period", new Date(now - PERIOD_LOOKBACK_MS).toISOString());
    if (error) throw error;
    for (const c of data ?? []) {
      if (!c.period) continue;
      const set = filled.get(c.task_id) ?? new Set<number>();
      set.add(Date.parse(c.period));
      filled.set(c.task_id, set);
    }
  }
  return filled;
}

async function remindReports(db: Db, now: number, projectId?: string): Promise<number> {
  let drafts = db.from("division_drafts").select("id").eq("status", "active");
  if (projectId) drafts = drafts.eq("project_id", projectId);
  const active = await drafts;
  if (active.error) throw active.error;
  const draftIds = (active.data ?? []).map((d) => d.id);

  let sent = 0;
  for (let i = 0; i < draftIds.length; i += 100) {
    const { data: tasks, error } = await db
      .from("tasks")
      .select(
        "id, project_id, title, report_every_days, report_time, report_anchor_at, created_at, progress, task_assignees(member_id), projects!tasks_project_id_fkey(time_shift_minutes)",
      )
      .in("draft_id", draftIds.slice(i, i + 100))
      .not("report_every_days", "is", null)
      .lt("progress", 100);
    if (error) throw error;
    const list = tasks ?? [];
    const filled = await filledPeriods(
      db,
      list.map((t) => t.id),
      now,
    );
    for (const t of list) {
      const due = remindersDue(scheduleTask(t), now, filled.get(t.id) ?? new Set());
      const assignees = t.task_assignees.map((a) => a.member_id);
      for (const r of due) {
        const period = new Date(r.period).toISOString();
        sent += await notifyMembers(db, t.project_id, assignees, {
          kind: r.kind,
          title:
            r.kind === "report_due"
              ? `該回報「${t.title}」的進度了`
              : `「${t.title}」已超過回報時間 2 小時`,
          body:
            r.kind === "report_due"
              ? "花一分鐘更新進度，讓組員知道目前做到哪裡。"
              : "還沒有人回報這一期的進度，記得補上。這則提醒只有負責人看得到。",
          link: `/p/${t.project_id}/report`,
          dedupeKey: `${r.kind}:${t.id}:${period}`,
        });
      }
    }
  }
  return sent;
}

async function remindMissedRechecks(db: Db, now: number, projectId?: string): Promise<number> {
  let query = db
    .from("reviews")
    .select(
      "checkin_id, project_id, checkin_member_id, checkins!reviews_checkin_fkey(tasks(title))",
    )
    .eq("kind", "assigned")
    .eq("round", 1)
    .eq("result", "question")
    .lte("recheck_due_at", new Date(now).toISOString())
    .gte("recheck_due_at", new Date(now - RECHECK_LOOKBACK_MS).toISOString());
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  const list = data ?? [];
  if (list.length === 0) return 0;

  const rechecked = await db
    .from("checkins")
    .select("parent_checkin_id")
    .in(
      "parent_checkin_id",
      list.map((r) => r.checkin_id),
    );
  if (rechecked.error) throw rechecked.error;
  const done = new Set((rechecked.data ?? []).map((c) => c.parent_checkin_id));

  let sent = 0;
  for (const r of list) {
    if (done.has(r.checkin_id)) continue;
    const title = r.checkins?.tasks?.title ?? "任務";
    sent += await notifyProject(db, r.project_id, {
      kind: "recheck_missed",
      title: `需要協調：「${title}」沒有在期限內重新回報`,
      body: "被提出疑問後超過期限沒有重新回報，需要有人出來協調。詳情在個人頁最上方。",
      link: `/p/${r.project_id}/personal`,
      dedupeKey: `recheck_missed:${r.checkin_id}`,
    });
  }
  return sent;
}
