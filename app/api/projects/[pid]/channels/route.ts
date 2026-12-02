// owner: C | B uses this API to create public/private text chat rooms.
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { CreateChannelInput } from "@/lib/schemas/week2-chat";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, CreateChannelInput);
  const { data, error } = await createAdminClient().rpc("create_week2_channel", {
    p_project_id: pid, p_member_id: member.id, p_name: input.name,
    p_is_private: input.isPrivate, p_member_ids: input.memberIds, p_allow_ai: input.allowAi,
  });
  if (error) {
    switch (error.message) {
      case "PROJECT_NOT_FOUND": throw new ApiError(404, "PROJECT_NOT_FOUND", "找不到這個專題");
      case "NOT_MEMBER": throw new ApiError(403, "NOT_MEMBER", "你不是這個專題的組員");
      case "CHANNEL_INVALID": throw new ApiError(400, "VALIDATION_FAILED", "聊天室名稱或成員不正確");
      default: throw error;
    }
  }
  if (!data) throw new ApiError(500, "INTERNAL", "建立聊天室失敗");
  const c = data as Database["public"]["Tables"]["channels"]["Row"];
  return json({ channel: { id: c.id, projectId: c.project_id, name: c.name,
    isPrivate: c.is_private, isDefault: c.is_default, allowAi: c.allow_ai,
    createdBy: c.created_by, createdAt: c.created_at } }, 201);
});
