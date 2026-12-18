// GET /api/tasks/[tid]/history — 任務的回報紀錄（新的在前）＋下次回報。owner：D（12/19 組上決議）
// 組員都看得到（回報本來就公開）；疑問只給 AI 改寫的中立版本，不回傳原文與提問人。
import { requireMember, requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, type Ctx } from "@/lib/api/http";
import { loadReportHistory, loadReportSchedule, shiftYmd } from "@/lib/reviews/report-history";
import { id } from "@/lib/schemas/common";
import { TaskReportHistory } from "@/lib/schemas/week4-report-history";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"tid">) => {
  const user = await requireUser();
  const tid = id.parse((await ctx.params).tid);
  const db = createAdminClient();
  const task = await db
    .from("tasks")
    .select(
      "id, project_id, title, deadline, progress, milestone_id, report_every_days, projects!tasks_project_id_fkey(time_shift_minutes), task_assignees(member_id, members(display_name, color))",
    )
    .eq("id", tid)
    .maybeSingle();
  if (task.error) throw task.error;
  if (!task.data) throw new ApiError(404, "TASK_NOT_FOUND", "找不到這項任務");
  await requireMember(task.data.project_id, user);
  const shift = task.data.projects?.time_shift_minutes ?? 0;
  const [reports, [schedule]] = await Promise.all([
    loadReportHistory(db, tid, shift),
    loadReportSchedule(db, [tid], Date.now()),
  ]);
  return json(
    TaskReportHistory.parse({
      task: {
        id: task.data.id,
        title: task.data.title,
        deadline: shiftYmd(task.data.deadline, shift),
        progress: task.data.progress,
        milestoneId: task.data.milestone_id,
        reportEveryDays: task.data.report_every_days,
      },
      assignees: task.data.task_assignees.map((a) => ({
        memberId: a.member_id,
        displayName: a.members?.display_name ?? "已退出的組員",
        color: a.members?.color ?? "",
      })),
      nextReportAt: schedule?.nextReportAt ?? null,
      reportOverdue: schedule?.reportOverdue ?? false,
      reports,
    }),
  );
});
