// GET /api/help-requests/mine — owner: C | Only the caller's invitations and own groups.
import { requireUser } from "@/lib/api/auth";
import { handle, json } from "@/lib/api/http";
import { MyHelpResult } from "@/lib/schemas/week3-help";
import { createClient } from "@/lib/supabase/server";
import { mapHelpGroup } from "../_shared";

export const GET = handle(async () => {
  const user = await requireUser();
  const db = await createClient();
  const [groups, invites, own] = await Promise.all([
    db.from("help_request_groups").select("*, tasks!help_groups_task_fkey(title), members!help_groups_requester_fkey(display_name)").order("asked_at", { ascending: false }),
    db.from("help_requests").select("id, group_id, status"),
    db.from("members").select("id").eq("user_id", user.id),
  ]);
  if (groups.error) throw groups.error;
  if (invites.error) throw invites.error;
  if (own.error) throw own.error;
  const ownIds = new Set(own.data.map((m) => m.id));
  const byGroup = new Map(invites.data.map((h) => [h.group_id, h]));
  const sent = [];
  const received = [];
  for (const row of groups.data) {
    const group = mapHelpGroup(row);
    const invite = byGroup.get(group.id);
    const item = {
      ...group,
      taskTitle: row.tasks?.title ?? "任務",
      requesterName: row.members?.display_name ?? "組員",
      invitationId: invite?.id ?? null,
      // Closed groups reveal only the overall result and whether I accepted.
      myResponse: invite ? (group.status === "pending" || invite.status === "accepted" ? invite.status : null) : null,
    };
    if (ownIds.has(group.requesterId)) sent.push(item);
    else if (invite) received.push(item);
  }
  return json(MyHelpResult.parse({ sent, received }));
});
