// owner: C | Cross-project active tasks for the logged-in assignee.
// D (W2): adds nextReportAt / reportOverdue from lib/rules/report-schedule.ts.
// D (W3): adds deadlineCheck / noteRequired (截止前檢查).
import { requireUser } from "@/lib/api/auth";
import { handle, json } from "@/lib/api/http";
import { filledPeriods, scheduleTask } from "@/lib/reviews/reminders";
import { nextReportAt, noteRequired } from "@/lib/rules/report-schedule";
import { MyTasksResult } from "@/lib/schemas/week2-chat";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayInTaipei } from "@/lib/time";

export const GET = handle(async () => {
  await requireUser();
  const db = await createClient();
  const { data, error } = await db.rpc("list_week2_my_tasks");
  if (error) throw error;
  const { tasks } = MyTasksResult.parse({ tasks: data });

  // The RPC already limited rows to the caller's active tasks; read schedule fields for those ids.
  const ids = tasks.map((t) => t.id);
  if (ids.length === 0) return json({ tasks });
  const now = Date.now();
  const admin = createAdminClient();
  const readSchedules = async () => {
    const rows = [];
    for (let i = 0; i < ids.length; i += 100) {
      const r = await admin
        .from("tasks")
        .select(
          "id, report_every_days, report_time, report_anchor_at, created_at, deadline, progress, projects!tasks_project_id_fkey(time_shift_minutes), milestones!tasks_milestone_project_fkey(start_date, end_date)",
        )
        .in("id", ids.slice(i, i + 100));
      if (r.error) throw r.error;
      rows.push(...(r.data ?? []));
    }
    return new Map(
      rows.map((r) => [r.id, { ...scheduleTask(r), endDate: r.milestones?.end_date ?? null }]),
    );
  };
  const [schedule, filled] = await Promise.all([readSchedules(), filledPeriods(admin, ids, now)]);
  return json(
    MyTasksResult.parse({
      tasks: tasks.map((t) => {
        const s = schedule.get(t.id);
        const taskFilled = filled.get(t.id) ?? new Set<number>();
        const next = s ? nextReportAt(s, now, taskFilled) : null;
        return {
          ...t,
          nextReportAt: next ? new Date(next.dueAt).toISOString() : null,
          reportOverdue: next?.overdue ?? false,
          deadlineCheck: next?.deadlineCheck ?? false,
          milestoneEnded: s?.endDate ? todayInTaipei(new Date(now)) > s.endDate : false,
          noteRequired: s !== undefined && noteRequired(s, now, taskFilled),
        };
      }),
    }),
  );
});
