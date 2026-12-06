// POST /api/projects/[pid]/discussions — 「現在討論」：開（或回到）這個 Milestone 的討論分工聊天室
// owner：D｜規格：spec-changes #35；契約：lib/schemas/week2-imports.ts
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { DiscussionInput, type DiscussionResult } from "@/lib/schemas/week2-imports";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

type ChannelRow = Database["public"]["Tables"]["channels"]["Row"];

/**
 * 組員都能開；不需要編輯鎖（討論完要「整理成分工」時才需要）。
 * - 這個 Milestone 已經有討論聊天室 → 回傳那間（200, created = false）
 * - 沒有 → 建立「{Milestone 名稱} 討論分工」：全組、公開、開 AI 讀取（201, created = true）
 * - Milestone 不在這個專題 → 404 MILESTONE_NOT_FOUND
 */
export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, DiscussionInput);

  const { data, error } = await createAdminClient().rpc("ensure_week2_discussion_channel", {
    p_project_id: pid,
    p_milestone_id: input.milestoneId,
    p_member_id: member.id,
  });
  if (error) {
    switch (error.message) {
      case "PROJECT_NOT_FOUND":
        throw new ApiError(404, "PROJECT_NOT_FOUND", "找不到這個專題");
      case "NOT_MEMBER":
        throw new ApiError(403, "NOT_MEMBER", "你不是這個專題的組員");
      case "MILESTONE_NOT_FOUND":
        throw new ApiError(404, "MILESTONE_NOT_FOUND", "找不到這個 Milestone");
      default:
        throw error;
    }
  }
  const { channel, created } = data as unknown as { channel: ChannelRow; created: boolean };
  const result: DiscussionResult = {
    channel: { id: channel.id, name: channel.name, milestoneId: input.milestoneId },
    created,
  };
  return json(result, created ? 201 : 200);
});
