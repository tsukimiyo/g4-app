// POST /api/checkins/[cid]/recheck — 被提出疑問後重新回報（第二輪）
// owner: D（W2）｜spec-changes #37
// - 只有原回報人；只能針對第一輪「分配的檢查」有疑問的回報；2 天內；只能一次
// - 說明必填（回應疑問）；第二輪檢查人會同時看到第一輪的疑問與這段說明
// - 存成 kind = recheck、round = 2，並更新任務進度（submit_week2_recheck，同一個 transaction）
// - 送出後照常分配（回應之後才跑）：這筆重新回報會分給第一輪以外的另一位檢查人
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember, requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { bestEffort } from "@/lib/notifications/notify";
import { after } from "next/server";
import { processReviewJob } from "@/lib/reviews/dispatch";
import { RecheckInput } from "@/lib/schemas/week2-reviews";
import { syncEventsSoon } from "@/lib/events/sync";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

export const POST = handle(async (req: Request, ctx: Ctx<"cid">) => {
  const user = await requireUser();
  const cid = routeId((await ctx.params).cid);
  const db = createAdminClient();
  const found = await db.from("checkins").select("project_id").eq("id", cid).maybeSingle();
  if (found.error) throw found.error;
  if (!found.data) throw new ApiError(404, "CHECKIN_NOT_FOUND", "找不到這筆回報");
  const { member } = await requireMember(found.data.project_id, user);
  const input = await parseBody(req, RecheckInput);

  const { data, error } = await db.rpc("submit_week2_recheck", {
    p_parent_id: cid,
    p_member_id: member.id,
    p_progress: input.progress,
    p_note: input.note,
    ...(input.requestId ? { p_request_id: input.requestId } : {}),
  });
  if (error) {
    switch (error.message) {
      case "CHECKIN_NOT_FOUND":
        throw new ApiError(404, "CHECKIN_NOT_FOUND", "找不到這筆回報");
      case "TASK_NOT_FOUND":
        throw new ApiError(404, "TASK_NOT_FOUND", "找不到這項任務");
      case "PROJECT_NOT_FOUND":
        throw new ApiError(404, "PROJECT_NOT_FOUND", "找不到這個專題");
      case "NOT_REPORTER":
        throw new ApiError(403, "NOT_REPORTER", "只有原回報人可以重新回報");
      case "NOT_ASSIGNEE":
        throw new ApiError(403, "NOT_ASSIGNEE", "你已經不是這項任務的負責人");
      case "TASK_INACTIVE":
        throw new ApiError(409, "TASK_INACTIVE", "此任務已不屬於生效的分工");
      case "RECHECK_NOT_ALLOWED":
        throw new ApiError(409, "RECHECK_NOT_ALLOWED", "這筆回報不需要重新回報");
      case "RECHECK_EXPIRED":
        throw new ApiError(409, "RECHECK_EXPIRED", "已超過 2 天的重新回報期限");
      case "RECHECK_EXISTS":
        throw new ApiError(409, "RECHECK_EXISTS", "這筆回報已經重新回報過了");
      case "CHECKIN_REQUEST_CONFLICT":
        throw new ApiError(409, "CHECKIN_REQUEST_CONFLICT", "這次回報識別碼已被使用");
      case "CHECKIN_INVALID":
        throw new ApiError(400, "VALIDATION_FAILED", "回報內容不正確");
      default:
        throw error;
    }
  }
  const c = data as Database["public"]["Tables"]["checkins"]["Row"];
  // 12/14：分配檢查人在回應之後跑（after），重新回報不用等；失敗由排程補做
  after(() => bestEffort(() => processReviewJob(db, c.id)));
  syncEventsSoon(c.project_id);
  return json(
    {
      checkin: {
        id: c.id,
        projectId: c.project_id,
        taskId: c.task_id,
        memberId: c.member_id,
        progress: c.progress,
        note: c.note,
        kind: c.kind,
        period: c.period,
        round: c.round,
        parentCheckinId: c.parent_checkin_id,
        createdAt: c.created_at,
      },
    },
    201,
  );
});
