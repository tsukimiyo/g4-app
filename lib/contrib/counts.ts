// 貢獻表的「完成回報 x／y」「完成檢查 x／y」（12/19 組上決議）。owner：D
// 規則在 lib/rules/contribution-counts.ts；這裡只讀資料。只能在權限檢查之後呼叫（admin client）。
import "server-only";
import { reportCounts, reviewCounts, type PeriodCount } from "@/lib/rules/contribution-counts";
import { scheduleTask } from "@/lib/reviews/reminders";
import { SCHEDULE_COLUMNS } from "@/lib/reviews/report-history";
import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;
const PAGE = 1000;

export type MemberCounts = { reports: PeriodCount; reviews: PeriodCount };

export async function loadMemberCounts(
  db: Db,
  projectId: string,
  now: number,
): Promise<Map<string, MemberCounts>> {
  const [tasks, checkins, reviews] = await Promise.all([
    db
      .from("tasks")
      .select(
        `${SCHEDULE_COLUMNS}, task_assignees(member_id), division_drafts!tasks_draft_id_fkey!inner(status)`,
      )
      .eq("project_id", projectId),
    pages(db, projectId, "checkins"),
    pages(db, projectId, "reviews"),
  ]);
  if (tasks.error) throw tasks.error;

  const filled = new Map<string, number[]>();
  const completed = new Map<string, number>();
  for (const c of checkins) {
    if (c.kind === "routine" && c.period) {
      const list = filled.get(c.task_id) ?? [];
      const at = Date.parse(c.period);
      if (!list.includes(at)) list.push(at);
      filled.set(c.task_id, list);
    }
    if (c.progress >= 100) {
      const at = Date.parse(c.created_at);
      completed.set(c.task_id, Math.min(completed.get(c.task_id) ?? Infinity, at));
    }
  }
  const reports = reportCounts(
    tasks.data
      .filter((t) => t.division_drafts.status === "active")
      .map((t) => ({
        schedule: scheduleTask(t),
        assigneeIds: t.task_assignees.map((a) => a.member_id),
        filled: filled.get(t.id) ?? [],
        completedAt: t.progress >= 100 ? (completed.get(t.id) ?? null) : null,
      })),
    now,
  );
  const checks = reviewCounts(
    reviews.map((r) => ({ reviewerId: r.reviewer_id, reviewed: r.reviewed_at !== null })),
  );
  const ids = new Set([...reports.keys(), ...checks.keys()]);
  return new Map(
    [...ids].map((id) => [
      id,
      {
        reports: reports.get(id) ?? { done: 0, due: 0 },
        reviews: checks.get(id) ?? { done: 0, due: 0 },
      },
    ]),
  );
}

async function pages(db: Db, projectId: string, table: "checkins"): Promise<CheckinRow[]>;
async function pages(db: Db, projectId: string, table: "reviews"): Promise<ReviewRow[]>;
async function pages(db: Db, projectId: string, table: "checkins" | "reviews") {
  const rows: (CheckinRow | ReviewRow)[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const r =
      table === "checkins"
        ? await db
            .from("checkins")
            .select("task_id, kind, period, progress, created_at")
            .eq("project_id", projectId)
            .order("created_at")
            .order("id")
            .range(offset, offset + PAGE - 1)
        : await db
            .from("reviews")
            .select("reviewer_id, reviewed_at")
            .eq("project_id", projectId)
            .eq("kind", "assigned")
            .order("created_at")
            .order("id")
            .range(offset, offset + PAGE - 1);
    if (r.error) throw r.error;
    rows.push(...r.data);
    if (r.data.length < PAGE) break;
  }
  return rows;
}

type CheckinRow = {
  task_id: string;
  kind: string;
  period: string | null;
  progress: number;
  created_at: string;
};
type ReviewRow = { reviewer_id: string; reviewed_at: string | null };
