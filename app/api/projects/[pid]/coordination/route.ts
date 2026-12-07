// GET /api/projects/[pid]/coordination — 「需要協調」事件（全組可看）
// owner: D（12/8 組上決議）｜規則見 lib/reviews/coordination.ts
// reviews 表前端讀不到；這裡只回傳任務與負責人，永遠不回傳檢查人或疑問原文。
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { buildCoordinationEvents, type CoordinationTask } from "@/lib/reviews/coordination";
import { deadlineEndsAt, findMissedReports, findPassedDeadlines } from "@/lib/reviews/reminders";
import { REPORT_GRACE_MS } from "@/lib/rules/report-schedule";
import { CoordinationList } from "@/lib/schemas/week2-coordination";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  await requireMember(pid);
  const db = createAdminClient();

  const reviews = await db
    .from("reviews")
    .select(
      "checkin_id, round, reviewed_at, recheck_due_at, checkins!reviews_checkin_fkey(task_id)",
    )
    .eq("project_id", pid)
    .eq("kind", "assigned")
    .eq("result", "question");
  if (reviews.error) throw reviews.error;
  const rows = (reviews.data ?? []).filter((r) => r.checkins);
  const now = new Date();
  const [missed, passed] = await Promise.all([
    findMissedReports(db, now.getTime(), pid),
    findPassedDeadlines(db, now.getTime(), pid),
  ]);
  if (rows.length === 0 && missed.length === 0 && passed.length === 0)
    return json(CoordinationList.parse({ events: [] }));

  const taskIds = [
    ...new Set([
      ...rows.map((r) => r.checkins!.task_id),
      ...missed.map((m) => m.taskId),
      ...passed.map((p) => p.taskId),
    ]),
  ];
  const [rechecks, tasks] = await Promise.all([
    db
      .from("checkins")
      .select("parent_checkin_id")
      .eq("project_id", pid)
      .in(
        "parent_checkin_id",
        rows.filter((r) => r.round === 1).map((r) => r.checkin_id),
      ),
    db
      .from("tasks")
      .select(
        "id, title, progress, milestone_id, milestones!tasks_milestone_project_fkey(name), division_drafts!tasks_draft_id_fkey!inner(status), task_assignees(member_id, members(display_name))",
      )
      .eq("project_id", pid)
      .eq("division_drafts.status", "active")
      .in("id", taskIds),
  ]);
  if (rechecks.error) throw rechecks.error;
  if (tasks.error) throw tasks.error;

  const taskMap = new Map<string, CoordinationTask>();
  for (const t of tasks.data ?? []) {
    if (!t.milestone_id) continue;
    taskMap.set(t.id, {
      id: t.id,
      title: t.title,
      progress: t.progress,
      milestoneId: t.milestone_id,
      milestoneName: t.milestones?.name ?? "",
      assignees: t.task_assignees.map((a) => ({
        memberId: a.member_id,
        displayName: a.members?.display_name ?? "組員",
      })),
    });
  }
  const events = buildCoordinationEvents(
    rows.map((r) => ({
      checkinId: r.checkin_id,
      round: r.round,
      reviewedAt: r.reviewed_at,
      recheckDueAt: r.recheck_due_at,
      taskId: r.checkins!.task_id,
    })),
    new Set((rechecks.data ?? []).map((c) => c.parent_checkin_id).filter((x) => x !== null)),
    taskMap,
    now,
    [
      ...missed.map((m) => ({
        taskId: m.taskId,
        key: `report_missed:${m.taskId}:${m.lastCheckinId ?? "none"}`,
        reason: "report_missed" as const,
        startedAt: m.period + REPORT_GRACE_MS,
      })),
      ...passed.map((p) => ({
        taskId: p.taskId,
        key: `deadline_passed:${p.taskId}`,
        reason: "deadline_passed" as const,
        startedAt: deadlineEndsAt(p.deadline),
      })),
    ],
  );
  return json(CoordinationList.parse({ events }));
});
