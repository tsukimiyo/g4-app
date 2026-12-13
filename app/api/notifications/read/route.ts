// POST /api/notifications/read — 標記已讀
// owner: D（W2）｜spec-changes #34
// body：{ ids: [...] } 或 { all: true, projectId?: ... }；只會改到登入者自己的通知
import { requireMember, requireUser } from "@/lib/api/auth";
import { handle, json, parseBody } from "@/lib/api/http";
import {
  MarkNotificationsReadInput,
  MarkNotificationsReadResult,
} from "@/lib/schemas/week2-notifications";
import { createAdminClient } from "@/lib/supabase/admin";

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const input = await parseBody(req, MarkNotificationsReadInput);
  if ("all" in input && input.projectId) await requireMember(input.projectId, user);

  const db = createAdminClient();
  const mine = await db.from("members").select("id").eq("user_id", user.id);
  if (mine.error) throw mine.error;
  const memberIds = (mine.data ?? []).map((m) => m.id);
  if (memberIds.length === 0) return json(MarkNotificationsReadResult.parse({ updated: 0 }));

  let update = db
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .in("member_id", memberIds)
    .is("read_at", null);
  if ("ids" in input) update = update.in("id", input.ids);
  else if (input.projectId) update = update.eq("project_id", input.projectId);
  const { data, error } = await update.select("id");
  if (error) throw error;
  return json(MarkNotificationsReadResult.parse({ updated: data?.length ?? 0 }));
});
