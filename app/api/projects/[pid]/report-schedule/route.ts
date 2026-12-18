// GET /api/projects/[pid]/report-schedule — 生效中每個任務的下次回報（分工表用）。owner：D（12/19 組上決議）
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { loadReportSchedule } from "@/lib/reviews/report-history";
import { ReportScheduleList } from "@/lib/schemas/week4-report-history";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  await requireMember(pid);
  const db = createAdminClient();
  const tasks = await db
    .from("tasks")
    .select("id, division_drafts!tasks_draft_id_fkey!inner(status)")
    .eq("project_id", pid)
    .eq("division_drafts.status", "active")
    .lt("progress", 100)
    .not("report_every_days", "is", null);
  if (tasks.error) throw tasks.error;
  const ids = (tasks.data ?? []).map((t) => t.id);
  return json(ReportScheduleList.parse({ tasks: await loadReportSchedule(db, ids, Date.now()) }));
});
