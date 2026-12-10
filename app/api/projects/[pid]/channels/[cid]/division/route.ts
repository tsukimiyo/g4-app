// GET /api/projects/[pid]/channels/[cid]/division — 聊天室的「整理成分工」狀態（給 B）
// owner：D（Week 3，spec-changes #44）｜契約與畫面用法：lib/schemas/week2-imports.ts 的 ChatDivisionStatus
import { routeId } from "@/app/api/drafts/_shared";
import { lastSubmittedUntil } from "@/app/api/projects/[pid]/imports/chat/_cursor";
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { ChatDivisionStatus } from "@/lib/schemas/week2-imports";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (req: Request, ctx: Ctx<"pid" | "cid">) => {
  const params = await ctx.params;
  const pid = routeId(params.pid);
  const cid = routeId(params.cid);
  const { member } = await requireMember(pid);
  const db = createAdminClient();

  const channel = await db
    .from("channels")
    .select("id, is_private, milestone_id")
    .eq("id", cid)
    .eq("project_id", pid)
    .maybeSingle();
  if (channel.error) throw channel.error;
  const notFound = new ApiError(404, "CHANNEL_NOT_FOUND", "找不到這個聊天室");
  if (!channel.data) throw notFound;
  if (channel.data.is_private) {
    const joined = await db
      .from("channel_members")
      .select("id")
      .eq("channel_id", cid)
      .eq("member_id", member.id)
      .maybeSingle();
    if (joined.error) throw joined.error;
    if (!joined.data) throw notFound;
  }

  const queryMid = new URL(req.url).searchParams.get("milestoneId");
  const parsedMid = queryMid === null ? null : id.safeParse(queryMid);
  if (parsedMid && !parsedMid.success) {
    throw new ApiError(400, "VALIDATION_FAILED", "milestoneId 格式不正確");
  }
  const mid = parsedMid?.data ?? channel.data.milestone_id;
  if (!mid) throw new ApiError(400, "MILESTONE_REQUIRED", "請指定要整理到哪個里程碑");
  const milestone = await db
    .from("milestones")
    .select("id")
    .eq("id", mid)
    .eq("project_id", pid)
    .maybeSingle();
  if (milestone.error) throw milestone.error;
  if (!milestone.data) throw new ApiError(404, "MILESTONE_NOT_FOUND", "找不到這個里程碑");

  const until = await lastSubmittedUntil(db, cid);
  let count = db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("channel_id", cid);
  if (until) count = count.gt("created_at", until);
  const [lock, draft, messages] = await Promise.all([
    db
      .from("milestone_locks")
      .select("locked_by, expires_at, members!milestone_locks_member_project_fkey(display_name)")
      .eq("milestone_id", mid)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle(),
    db
      .from("division_drafts")
      .select(
        "id, updated_at, import_id, transcript_imports!division_drafts_import_id_fkey(channel_id)",
      )
      .eq("milestone_id", mid)
      .eq("status", "draft")
      .maybeSingle(),
    count,
  ]);
  if (lock.error) throw lock.error;
  if (draft.error) throw draft.error;
  if (messages.error) throw messages.error;

  return json(
    ChatDivisionStatus.parse({
      milestoneId: mid,
      editing: lock.data
        ? {
            memberId: lock.data.locked_by,
            displayName: lock.data.members?.display_name ?? "組員",
            expiresAt: lock.data.expires_at,
            isMe: lock.data.locked_by === member.id,
          }
        : null,
      openDraft: draft.data
        ? {
            id: draft.data.id,
            updatedAt: draft.data.updated_at,
            fromThisChat: draft.data.transcript_imports?.channel_id === cid,
          }
        : null,
      lastSubmittedUntil: until,
      newMessages: messages.count ?? 0,
    }),
  );
});
