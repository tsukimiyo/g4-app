// POST /api/projects/[pid]/imports/chat — 「整理成分工」／「聊天室匯入」：把聊天室訊息變成一份匯入
// owner：D｜規格：spec-changes #35；契約：lib/schemas/week2-imports.ts
import { routeId } from "@/app/api/drafts/_shared";
import { assertMilestoneLock, projectMembers } from "@/app/api/imports/_shared";
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import type { ImportResult } from "@/lib/schemas/api";
import { ChatImportInput } from "@/lib/schemas/week2-imports";
import { createAdminClient } from "@/lib/supabase/admin";
import { chatToTranscript } from "@/lib/transcript/chat-to-transcript";
import { MAX_MESSAGES } from "@/lib/transcript/parse-txt";

/**
 * 1. 組員＋持有該 Milestone 的編輯鎖（與上傳逐字稿相同）
 * 2. 聊天室要在這個專題、看得到（私人聊天室要是成員）→ 否則 404 CHANNEL_NOT_FOUND；
 *    沒開 AI 讀取 → 403 AI_NOT_ALLOWED
 * 3. 只讀這個聊天室「上次整理成分工（status = done）之後」的訊息，最多最新的 MAX_MESSAGES 則；
 *    沒有新訊息 → 409 NO_NEW_MESSAGES
 * 4. insert transcript_imports（status = mapped、channel_id、messages_until）＋ transcript_messages
 *    （member_id 就是發言的組員；每句帶自己的日期）。第二步失敗就刪掉第一步建的 import
 * 5. 回傳 ImportResult（201，autoMapped = true）；前端接著呼叫 POST /api/imports/[iid]/extract
 */
export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, ChatImportInput);
  const db = createAdminClient();

  await assertMilestoneLock(db, {
    projectId: pid,
    milestoneId: input.milestoneId,
    memberId: member.id,
    lockToken: input.lockToken,
  });

  const channel = await db
    .from("channels")
    .select("id, name, is_private, allow_ai")
    .eq("id", input.channelId)
    .eq("project_id", pid)
    .maybeSingle();
  if (channel.error) throw channel.error;
  if (!channel.data) throw new ApiError(404, "CHANNEL_NOT_FOUND", "找不到這個聊天室");
  if (channel.data.is_private) {
    const joined = await db
      .from("channel_members")
      .select("id")
      .eq("channel_id", input.channelId)
      .eq("member_id", member.id)
      .maybeSingle();
    if (joined.error) throw joined.error;
    if (!joined.data) throw new ApiError(404, "CHANNEL_NOT_FOUND", "找不到這個聊天室");
  }
  if (!channel.data.allow_ai) {
    throw new ApiError(403, "AI_NOT_ALLOWED", "這個聊天室沒有開啟 AI 讀取聊天紀錄");
  }

  const previous = await db
    .from("transcript_imports")
    .select("messages_until")
    .eq("channel_id", input.channelId)
    .eq("status", "done")
    .not("messages_until", "is", null)
    .order("messages_until", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (previous.error) throw previous.error;

  let query = db
    .from("messages")
    .select("sender_id, content, created_at")
    .eq("channel_id", input.channelId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(MAX_MESSAGES);
  if (previous.data?.messages_until) query = query.gt("created_at", previous.data.messages_until);
  const [rows, members] = await Promise.all([query, projectMembers(db, pid)]);
  if (rows.error) throw rows.error;

  const transcript = chatToTranscript(
    (rows.data ?? [])
      .reverse()
      .map((m) => ({ senderId: m.sender_id, content: m.content, createdAt: m.created_at })),
    members.map((m) => ({ id: m.id, displayName: m.display_name })),
  );
  if (!transcript) {
    throw new ApiError(409, "NO_NEW_MESSAGES", "上次整理成分工之後，聊天室還沒有新的訊息");
  }

  const created = await db
    .from("transcript_imports")
    .insert({
      project_id: pid,
      title: channel.data.name,
      meeting_date: transcript.meetingDate,
      message_count: transcript.messages.length,
      status: "mapped",
      created_by: member.id,
      milestone_id: input.milestoneId,
      channel_id: input.channelId,
      messages_until: transcript.until,
    })
    .select("id")
    .single();
  if (created.error) throw created.error;
  const importId = created.data.id;

  const inserted = await db.from("transcript_messages").insert(
    transcript.messages.map((m) => ({
      import_id: importId,
      idx: m.idx,
      time: m.time,
      speaker_raw: m.speakerRaw,
      member_id: m.memberId,
      text: m.text,
      date: m.date ?? null,
    })),
  );
  if (inserted.error) {
    await db.from("transcript_imports").delete().eq("id", importId);
    throw inserted.error;
  }

  const result: ImportResult = {
    importId,
    messageCount: transcript.messages.length,
    meetingDate: transcript.meetingDate,
    speakers: transcript.speakers.map((s) => ({
      speakerRaw: s.speakerRaw,
      suggestedMemberId: s.memberId,
      matchedBy: "exact",
    })),
    autoMapped: true,
  };
  return json(result, 201);
});
