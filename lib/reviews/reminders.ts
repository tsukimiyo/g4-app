// owner: D | Week 2 scheduled reminders (spec-changes #37)
// /api/cron/tick（pg_cron 每 5 分鐘）與測試模式手動觸發共用。只能在權限檢查之後呼叫。
//
// 每次執行：
// 1. 補做還沒處理的檢查分配（送出回報時分配失敗的）
// 2. 例行回報：回報日當天 09:00 提醒負責人「今天要回報」；隔天 09:00 還沒人回報 → 再私下提醒一次
// 3. 被提出疑問後 2 天內沒有重新回報 → 通知全組
// 4. 回報日隔天 23:59（截止 + 24 小時）還是沒有任何回報 → 通知全組（需要協調，12/8 決議、12/13 改時間）
//    截止前檢查（Week 3）：提醒文字不同；截止 + 12 小時就通知全組
// 5. 任務截止日已過還沒完工 → 通知全組（需要協調，12/9 組上回饋）
// 通知都有 dedupeKey，同一期重跑不會重複發。
import "server-only";
import { notifyMembers, notifyProject } from "@/lib/notifications/notify";
import { processPendingReviewJobs } from "@/lib/reviews/dispatch";
import {
  isDeadlineCheck,
  missedGraceMs,
  milestoneDays,
  missedReportPeriod,
  remindersDue,
  type ScheduleTask,
} from "@/lib/rules/report-schedule";
import type { createAdminClient } from "@/lib/supabase/admin";
import { toHm, todayInTaipei } from "@/lib/time";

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
  reportMissed: number;
  deadlineMissed: number;
};

export async function runReminderPass(
  db: Db,
  {
    now = Date.now(),
    projectId,
    data = loadPassData(db, now, projectId),
  }: { now?: number; projectId?: string; data?: PassData } = {},
): Promise<ReminderPassResult> {
  // 五個步驟寫的是不同種類的通知，也不讀彼此的結果，可以一起跑
  const [reviewJobs, reportReminders, recheckMissed, reportMissed, deadlineMissed] =
    await Promise.all([
      processPendingReviewJobs(db, { now, projectId }),
      remindReports(db, now, data),
      remindMissedRechecks(db, now, projectId),
      remindMissedReports(db, data),
      remindDeadlinesPassed(db, data),
    ]);
  return { reviewJobs, reportReminders, recheckMissed, reportMissed, deadlineMissed };
}

/** 一次排程裡，提醒與事件同步都要用的資料：只查一次，兩邊共用 */
export type PassData = {
  scheduled: Promise<ScheduledBatch[]>;
  missed: Promise<MissedReport[]>;
  passed: Promise<PassedDeadline[]>;
};

export function loadPassData(db: Db, now: number, projectId?: string): PassData {
  const scheduled = loadScheduledTasks(db, now, projectId);
  const data = {
    scheduled,
    missed: findMissedReports(db, now, projectId, scheduled),
    passed: findPassedDeadlines(db, now, projectId),
  };
  // 錯誤由使用資料的步驟處理；這裡只避免還沒有人等待時被當成未處理的錯誤
  for (const p of Object.values(data)) p.catch(() => undefined);
  return data;
}

export type TaskScheduleRow = {
  id: string;
  report_every_days: number | null;
  report_time: string;
  report_anchor_at: string | null;
  created_at: string;
  deadline?: string | null;
  progress: number;
  /** 測試專題的時光機（select 時 embed projects(time_shift_minutes)） */
  projects?: { time_shift_minutes: number } | null;
  /** 截止前檢查用里程碑總日數（select 時 embed milestones(start_date, end_date)） */
  milestones?: { start_date: string; end_date: string } | null;
};

export function scheduleTask(row: TaskScheduleRow): ScheduleTask {
  return {
    reportEveryDays: row.report_every_days,
    reportTime: toHm(row.report_time),
    anchorAt: row.report_anchor_at ?? row.created_at,
    progress: row.progress,
    shiftMs: (row.projects?.time_shift_minutes ?? 0) * 60_000,
    deadline: row.deadline ?? null,
    startAt: row.created_at,
    milestoneDays: row.milestones
      ? milestoneDays(row.milestones.start_date, row.milestones.end_date)
      : null,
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

type ScheduledBatch = Awaited<ReturnType<typeof readScheduledBatch>>;

async function readScheduledBatch(db: Db, draftIds: readonly string[], now: number) {
  const { data, error } = await db
    .from("tasks")
    .select(
      "id, project_id, title, report_every_days, report_time, report_anchor_at, created_at, deadline, progress, task_assignees(member_id), projects!tasks_project_id_fkey(time_shift_minutes), milestones!tasks_milestone_project_fkey(start_date, end_date)",
    )
    .in("draft_id", draftIds)
    .not("report_every_days", "is", null)
    .lt("progress", 100);
  if (error) throw error;
  const tasks = data ?? [];
  const filled = await filledPeriods(
    db,
    tasks.map((t) => t.id),
    now,
  );
  return { tasks, filled };
}

/** 生效中、有設回報頻率、還沒完工的任務與已回報的期次（一次最多 100 份分工一批） */
async function loadScheduledTasks(
  db: Db,
  now: number,
  projectId?: string,
): Promise<ScheduledBatch[]> {
  let drafts = db.from("division_drafts").select("id").eq("status", "active");
  if (projectId) drafts = drafts.eq("project_id", projectId);
  const active = await drafts;
  if (active.error) throw active.error;
  const draftIds = (active.data ?? []).map((d) => d.id);
  const batches: ScheduledBatch[] = [];
  for (let i = 0; i < draftIds.length; i += 100)
    batches.push(await readScheduledBatch(db, draftIds.slice(i, i + 100), now));
  return batches;
}

async function remindReports(db: Db, now: number, data: PassData): Promise<number> {
  let sent = 0;
  for (const { tasks, filled } of await data.scheduled) {
    for (const t of tasks) {
      const due = remindersDue(scheduleTask(t), now, filled.get(t.id) ?? new Set());
      const assignees = t.task_assignees.map((a) => a.member_id);
      for (const r of due) {
        const period = new Date(r.period).toISOString();
        sent += await notifyMembers(db, t.project_id, assignees, {
          kind: r.kind,
          ...reminderText(r.kind, r.deadlineCheck, t.title),
          link: `/p/${t.project_id}/report`,
          dedupeKey: `${r.kind}:${t.id}:${period}`,
        });
      }
    }
  }
  return sent;
}

function reminderText(
  kind: "report_due" | "report_overdue",
  deadlineCheck: boolean,
  title: string,
): { title: string; body: string } {
  // 12/13：回報日那天 23:59 前回報就好；當天 09:00 提醒、隔天 09:00 私下提醒
  if (deadlineCheck)
    return kind === "report_due"
      ? {
          title: `「${title}」今天要做截止前回報`,
          body: "截止日快到了。今天 23:59 前回報目前進度，並寫一句還差哪些、來不來得及。",
        }
      : {
          title: `「${title}」昨天沒有做截止前回報`,
          body: "還沒有人做截止前回報，記得補上。今天中午前沒有補上，會通知全組協調。這則提醒只有負責人看得到。",
        };
  return kind === "report_due"
    ? {
        title: `今天要回報「${title}」的進度`,
        body: "今天 23:59 前更新進度，讓組員知道目前做到哪裡。",
      }
    : {
        title: `「${title}」昨天沒有回報`,
        body: "還沒有人回報這一期的進度，記得補上。今天 23:59 前沒有補上，會通知全組協調。這則提醒只有負責人看得到。",
      };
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

export type MissedReport = {
  taskId: string;
  projectId: string;
  title: string;
  /** 第一個沒補上的期次（epoch ms） */
  period: number;
  /** 需要協調開始的時間：截止 + 24 小時（截止前檢查是 + 12 小時） */
  startsAt: number;
  /** 沒做的是截止前檢查 */
  deadlineCheck: boolean;
  /** 任務目前的負責人（事件的當事人） */
  assigneeIds: string[];
  /** 最後一次回報的 id（沒有 = null）；再回報一次就換一個 key，事件結束 */
  lastCheckinId: string | null;
};

/** 這些任務最後一次回報（任何種類、任何負責人） */
async function lastReports(
  db: Db,
  taskIds: readonly string[],
): Promise<Map<string, { id: string; at: number }>> {
  const last = new Map<string, { id: string; at: number }>();
  for (let i = 0; i < taskIds.length; i += 100) {
    const { data, error } = await db
      .from("checkins")
      .select("id, task_id, created_at")
      .in("task_id", taskIds.slice(i, i + 100))
      .order("created_at", { ascending: false });
    if (error) throw error;
    for (const c of data ?? [])
      if (!last.has(c.task_id)) last.set(c.task_id, { id: c.id, at: Date.parse(c.created_at) });
  }
  return last;
}

/** 私下提醒後 24 小時仍沒有補回報的任務（需要協調；排程與 /coordination 共用） */
export async function findMissedReports(
  db: Db,
  now: number,
  projectId?: string,
  scheduled = loadScheduledTasks(db, now, projectId),
): Promise<MissedReport[]> {
  const out: MissedReport[] = [];
  for (const { tasks, filled } of await scheduled) {
    const last = await lastReports(
      db,
      tasks.map((t) => t.id),
    );
    for (const t of tasks) {
      const report = last.get(t.id) ?? null;
      const schedule = scheduleTask(t);
      const period = missedReportPeriod(
        schedule,
        now,
        filled.get(t.id) ?? new Set(),
        report?.at ?? null,
      );
      if (period === null) continue;
      out.push({
        taskId: t.id,
        projectId: t.project_id,
        title: t.title,
        period,
        startsAt: period + missedGraceMs(schedule, period),
        deadlineCheck: isDeadlineCheck(schedule, period),
        assigneeIds: t.task_assignees.map((a) => a.member_id),
        lastCheckinId: report?.id ?? null,
      });
    }
  }
  return out;
}

async function remindMissedReports(db: Db, data: PassData): Promise<number> {
  let sent = 0;
  for (const m of await data.missed) {
    sent += await notifyProject(db, m.projectId, {
      kind: "report_missed",
      title: m.deadlineCheck
        ? `需要協調：「${m.title}」沒有做截止前回報`
        : `需要協調：「${m.title}」一直沒有補回報`,
      body: m.deadlineCheck
        ? "截止前回報超過 12 小時還沒有人回報，需要有人出來協調。詳情在個人頁最上方。"
        : "超過回報時間又過了 24 小時，還是沒有人回報，需要有人出來協調。詳情在個人頁最上方。",
      link: `/p/${m.projectId}/personal`,
      // 不含時間：時光機快轉不會讓同一件事再通知一次；再回報一次之後才會有新的 key
      dedupeKey: `report_missed:${m.taskId}:${m.lastCheckinId ?? "none"}`,
    });
  }
  return sent;
}

export type PassedDeadline = {
  taskId: string;
  projectId: string;
  title: string;
  deadline: string;
  assigneeIds: string[];
};

/** 生效中、截止日（台北日期）已過、還沒完工的任務（不論有沒有設回報頻率） */
export async function findPassedDeadlines(
  db: Db,
  now: number,
  projectId?: string,
): Promise<PassedDeadline[]> {
  let drafts = db.from("division_drafts").select("id").eq("status", "active");
  if (projectId) drafts = drafts.eq("project_id", projectId);
  const active = await drafts;
  if (active.error) throw active.error;
  const draftIds = (active.data ?? []).map((d) => d.id);
  const today = todayInTaipei(new Date(now));
  const out: PassedDeadline[] = [];
  for (let i = 0; i < draftIds.length; i += 100) {
    const { data, error } = await db
      .from("tasks")
      .select("id, project_id, title, deadline, task_assignees(member_id)")
      .in("draft_id", draftIds.slice(i, i + 100))
      .lt("deadline", today)
      .lt("progress", 100);
    if (error) throw error;
    for (const t of data ?? [])
      out.push({
        taskId: t.id,
        projectId: t.project_id,
        title: t.title,
        deadline: t.deadline,
        assigneeIds: t.task_assignees.map((a) => a.member_id),
      });
  }
  return out;
}

/** 截止日當天結束（隔天 00:00 台北時間）＝需要協調開始的時間 */
export function deadlineEndsAt(deadline: string): number {
  return Date.parse(`${deadline}T00:00:00+08:00`) + DAY_MS;
}

async function remindDeadlinesPassed(db: Db, data: PassData): Promise<number> {
  let sent = 0;
  for (const t of await data.passed) {
    sent += await notifyProject(db, t.projectId, {
      kind: "deadline_missed",
      title: `需要協調：「${t.title}」已過截止日還沒完工`,
      body: "任務截止日已經過了，進度還沒到完工，需要有人出來協調。詳情在個人頁最上方。",
      link: `/p/${t.projectId}/personal`,
      // 只用任務 id：時光機會移動截止日，不能讓同一件事每天再通知一次
      dedupeKey: `deadline_missed:${t.taskId}`,
    });
  }
  return sent;
}
