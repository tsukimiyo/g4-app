// PATCH /api/projects/[pid]/channels/[cid] — 開關 AI 讀取聊天紀錄
// owner: D（12/13 組上回饋：聊天室應該可以隨時改能不能讓 AI 讀取）
// 聊天室成員都可以改（公開聊天室 = 全組；私人聊天室 = 裡面的成員）。改了之後用改的人的名義在聊天室留一句話，大家才知道。
// 關掉之後：不能整理成分工（imports/chat 會擋）、不能 @AI，紅色事件的 AI 方案不讀這間的討論（lib/events/agent.ts）。
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { ChannelSettingsInput } from "@/lib/schemas/week2-chat";
import { createAdminClient } from "@/lib/supabase/admin";

export const PATCH = handle(async (req: Request, ctx: Ctx<"pid" | "cid">) => {
  const params = await ctx.params;
  const pid = id.parse(params.pid);
  const { member } = await requireMember(pid);
  const cid = id.parse(params.cid);
  const input = await parseBody(req, ChannelSettingsInput);
  const db = createAdminClient();

  const { data: channel, error } = await db
    .from("channels")
    .select("id, is_private, allow_ai")
    .eq("project_id", pid)
    .eq("id", cid)
    .maybeSingle();
  if (error) throw error;
  if (!channel) throw new ApiError(404, "CHANNEL_NOT_FOUND", "找不到聊天室");
  if (channel.is_private) {
    const inside = await db
      .from("channel_members")
      .select("member_id")
      .eq("channel_id", cid)
      .eq("member_id", member.id)
      .maybeSingle();
    if (inside.error) throw inside.error;
    if (!inside.data) throw new ApiError(403, "NOT_CHANNEL_MEMBER", "你不在這個聊天室裡");
  }

  if (channel.allow_ai !== input.allowAi) {
    const updated = await db
      .from("channels")
      .update({ allow_ai: input.allowAi })
      .eq("id", cid)
      .eq("project_id", pid);
    if (updated.error) throw updated.error;
    const sent = await db.rpc("send_week2_message", {
      p_project_id: pid,
      p_channel_id: cid,
      p_member_id: member.id,
      p_content: input.allowAi ? "（我開啟了 AI 讀取聊天紀錄）" : "（我關閉了 AI 讀取聊天紀錄）",
    });
    if (sent.error) throw sent.error;
  }
  return json({ channel: { id: cid, allowAi: input.allowAi } });
});
