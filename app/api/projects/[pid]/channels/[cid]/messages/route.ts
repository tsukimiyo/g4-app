// owner: C | Send text only. Never trust a client-supplied sender ID.
import { after } from "next/server";
import { handleEventMessage } from "@/lib/events/agent";
import { requireMember } from "@/lib/api/auth";
import { agentMention } from "@/lib/rules/event-rules";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { SendMessageInput } from "@/lib/schemas/week2-chat";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

/** @AI 重新提出方案在回應送出後跑（after），要留時間給 AI */
export const maxDuration = 120;

export const POST = handle(async (req: Request, ctx: Ctx<"pid" | "cid">) => {
  const { pid: rawPid, cid: rawCid } = await ctx.params;
  const pid = id.parse(rawPid);
  const { member } = await requireMember(pid);
  const cid = id.parse(rawCid);
  const input = await parseBody(req, SendMessageInput);
  const { data, error } = await createAdminClient().rpc("send_week2_message", {
    p_project_id: pid, p_channel_id: cid, p_member_id: member.id, p_content: input.content,
  });
  if (error) {
    switch (error.message) {
      case "CHANNEL_NOT_FOUND": throw new ApiError(404, "CHANNEL_NOT_FOUND", "找不到聊天室");
      case "NOT_MEMBER": throw new ApiError(403, "NOT_MEMBER", "你不是這個專題的組員");
      case "CHANNEL_READ_ONLY": throw new ApiError(409, "CHANNEL_READ_ONLY", "事件聊天室已改為唯讀");
      case "MESSAGE_INVALID": throw new ApiError(400, "VALIDATION_FAILED", "訊息內容不正確");
      default: throw error;
    }
  }
  if (!data) throw new ApiError(500, "INTERNAL", "傳送訊息失敗");
  const m = data as Database["public"]["Tables"]["messages"]["Row"];
  // D：紅色事件聊天室打 @AI → 回應送出後依討論重新提出方案（AI 要幾秒到幾十秒）
  if (agentMention(m.content) !== null)
    after(() =>
      handleEventMessage(createAdminClient(), cid, {
        content: m.content, createdAt: m.created_at, projectId: pid, senderId: member.id,
      }).catch((err) => console.error(err)),
    );
  return json({ message: { id: m.id, projectId: m.project_id, channelId: m.channel_id,
    senderId: m.sender_id, content: m.content, createdAt: m.created_at } }, 201);
});
