// owner C | Week 2 milestone-scoped division.
import "server-only";
import { requireMember, type VerifiedUser } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/http";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";
import type { DraftTask } from "@/lib/schemas/division";
import { Week2Draft, Week2DraftWithWarnings, type Week2DraftWarning } from "@/lib/schemas/week2-division";
import { isBlockingMilestoneWarning, validateDivision, type ExistingDeadline } from "@/lib/rules/validate-division";
import { todayInTaipei } from "@/lib/time";
import { checkTaskIntegrity, draftFromRow, failRpc, projectContext } from "./_shared";

type Db = ReturnType<typeof createAdminClient>;
type DraftRow = Database["public"]["Tables"]["division_drafts"]["Row"];
export async function readDraftForDispatch(db: Db, did: string, user: VerifiedUser) {
  const { data, error } = await db.from("division_drafts").select("*").eq("id", did).maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError(404, "DRAFT_NOT_FOUND", "找不到這份草稿");
  const { member } = await requireMember(data.project_id, user);
  return { row: data, member };
}
export async function week2Context(db: Db, pid: string, mid: string) {
  const { data: milestone, error } = await db.from("milestones").select("*").eq("id", mid).eq("project_id", pid).maybeSingle();
  if (error) throw error;
  if (!milestone) throw new ApiError(404, "MILESTONE_NOT_FOUND", "找不到這個里程碑");
  const context = await projectContext(db, pid);
  const { data: active, error: activeError } = await db.from("division_drafts").select("id")
    .eq("project_id", pid).eq("milestone_id", mid).eq("status", "active").maybeSingle();
  if (activeError) throw activeError;
  const existingTasks: ExistingDeadline[] = [];
  if (active) {
    // Read the live task rows, not the draft JSON or client-provided history.
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await db.from("tasks").select("id,deadline,progress")
        .eq("project_id", pid).eq("milestone_id", mid).eq("draft_id", active.id)
        .order("id").range(offset, offset + pageSize - 1);
      if (error) throw error;
      const page = data ?? [];
      existingTasks.push(...page);
      if (page.length < pageSize) break;
    }
  }
  return { ...context, milestone, existingTasks };
}
type Context = Awaited<ReturnType<typeof week2Context>>;
export function week2Warnings(tasks: DraftTask[], context: Context): Week2DraftWarning[] {
  const warnings: Week2DraftWarning[] = validateDivision({ tasks, members: context.members,
    finalDeadline: context.milestone.end_date, today: todayInTaipei(), existingTasks: context.existingTasks });
  for (const t of tasks) if (t.deadline && t.deadline < context.milestone.start_date)
    warnings.push({ code: "DEADLINE_BEFORE_MILESTONE", taskKey: t.key });
  return warnings;
}
export function week2BlockingWarnings(tasks: DraftTask[], context: Context) {
  return week2Warnings(tasks, context).filter((warning) =>
    isBlockingMilestoneWarning(warning, tasks, context.existingTasks));
}
export function week2DraftResponse(row: DraftRow, context: Context) {
  const draft = Week2Draft.parse({ ...draftFromRow(row), milestoneId: row.milestone_id, updatedAt: row.updated_at });
  return Week2DraftWithWarnings.parse({ draft, warnings: week2Warnings(draft.tasks, context) });
}
export async function checkWeek2Tasks(db: Db, row: DraftRow, tasks: DraftTask[], context: Context) {
  await checkTaskIntegrity(db, row, tasks, context.members);
  const existing = tasks.flatMap(t => t.taskId ? [t.taskId] : []);
  if (!existing.length) return;
  const { data: active, error: activeError } = await db.from("division_drafts").select("id")
    .eq("milestone_id", context.milestone.id).eq("status", "active").maybeSingle();
  if (activeError) throw activeError;
  if (!active) throw new ApiError(400, "VALIDATION_FAILED", "沒有可重用的生效任務");
  // Query batches to avoid huge URLs. SQL activation independently enforces the same condition.
  for (let i=0; i<existing.length; i+=100) {
    const batch = existing.slice(i,i+100);
    const { data, error } = await db.from("tasks").select("id").eq("milestone_id", context.milestone.id)
      .eq("draft_id", active.id).in("id", batch);
    if (error) throw error;
    if (data?.length !== batch.length) throw new ApiError(400, "VALIDATION_FAILED", "只能重用本里程碑目前生效的任務");
  }
}
export function failWeek2Draft(error: { code?: string; message: string }): never {
  switch (error.message) {
    case "MILESTONE_REQUIRED": throw new ApiError(409, "MILESTONE_REQUIRED", "請從里程碑進入新版分工");
    case "MILESTONE_NOT_FOUND": throw new ApiError(404, "MILESTONE_NOT_FOUND", "找不到這個里程碑");
    case "EVENT_SUBMIT_FORBIDDEN": throw new ApiError(403, "EVENT_SUBMIT_FORBIDDEN", "只有協調者可以送出此事件的分工草稿");
    case "EVENT_EXPIRED": throw new ApiError(409, "EVENT_EXPIRED", "事件已超過處理期限");
    case "EVENT_NOT_OPEN": throw new ApiError(409, "EVENT_NOT_OPEN", "事件已結束，不能再送出此草稿");
    case "EDIT_LOCK_LOST": throw new ApiError(409, "EDIT_LOCK_LOST", "編輯權已失效，請重新進入");
    case "DRAFT_INVALID": throw new ApiError(409, "DRAFT_INVALID", "草稿資料已不完整，請重新整理");
  }
  if (error.code === "23505") throw new ApiError(409, "DRAFT_CHANGED", "草稿版本已變更，請再試一次");
  return failRpc(error);
}
