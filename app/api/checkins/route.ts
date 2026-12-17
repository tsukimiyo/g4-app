// owner: C | Routine/free progress report. D consumes private review jobs.
import { requireMember, requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody } from "@/lib/api/http";
import { SubmitCheckinInput } from "@/lib/schemas/week2-checkins";
import { bestEffort } from "@/lib/notifications/notify";
import { after } from "next/server";
import { processReviewJob } from "@/lib/reviews/dispatch";
import { syncEventsSoon } from "@/lib/events/sync";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const input = await parseBody(req, SubmitCheckinInput);
  const db = createAdminClient();
  const { data: task, error: readError } = await db.from("tasks")
    .select("project_id").eq("id", input.taskId).maybeSingle();
  if (readError) throw readError;
  if (!task) throw new ApiError(404, "TASK_NOT_FOUND", "找不到這項任務");
  const { member } = await requireMember(task.project_id, user);
  const { data, error } = await db.rpc("submit_week2_checkin", {
    p_task_id: input.taskId, p_member_id: member.id,
    // 12/9 組上回饋：不分例行／自由回報，每次回報都算進目前這一期（同一期可以回報很多次）
    p_progress: input.progress, p_kind: "routine",
    ...(input.note ? { p_note: input.note } : {}),
    ...(input.requestId ? { p_request_id: input.requestId } : {}),
  });
  if (error) {
    switch (error.message) {
      case "TASK_NOT_FOUND": throw new ApiError(404, "TASK_NOT_FOUND", "找不到這項任務");
      case "PROJECT_NOT_FOUND": throw new ApiError(404, "PROJECT_NOT_FOUND", "找不到這個專題");
      case "NOT_MEMBER": throw new ApiError(403, "NOT_MEMBER", "你不是這個專題的組員");
      case "NOT_ASSIGNEE": throw new ApiError(403, "NOT_ASSIGNEE", "你不是這項任務的負責人");
      case "TASK_INACTIVE": throw new ApiError(409, "TASK_INACTIVE", "此任務已不屬於生效的分工");
      case "FREQUENCY_NOT_SET": throw new ApiError(409, "FREQUENCY_NOT_SET", "請先設定回報頻率才能回報");
      case "CHECKIN_REQUEST_CONFLICT": throw new ApiError(409, "CHECKIN_REQUEST_CONFLICT", "這次回報識別碼已被使用");
      case "CHECKIN_INVALID": throw new ApiError(400, "VALIDATION_FAILED", "回報內容不正確");
      // D (W3): 截止前檢查一定要寫近況說明（trigger week2_set_routine_period）
      case "CHECK_NOTE_REQUIRED": throw new ApiError(400, "CHECK_NOTE_REQUIRED", "這次是截止前回報，請寫一句還差哪些、來不來得及");
      default: throw error;
    }
  }
  if (!data) throw new ApiError(500, "INTERNAL", "回報儲存失敗");
  const c = data as Database["public"]["Tables"]["checkins"]["Row"];
  // D: pick a reviewer for this report. The report itself is already saved; a dispatch failure
  // is retried by /api/cron/tick, so it must not fail this response.
  // 12/14: runs after the response (after) so the reporter doesn't wait ~7 database round trips.
  after(() => bestEffort(() => processReviewJob(db, c.id)));
  syncEventsSoon(c.project_id);
  return json({ checkin: { id: c.id, projectId: c.project_id, taskId: c.task_id,
    memberId: c.member_id, progress: c.progress, note: c.note, kind: c.kind,
    period: c.period, round: c.round, parentCheckinId: c.parent_checkin_id,
    createdAt: c.created_at } }, 201);
});
