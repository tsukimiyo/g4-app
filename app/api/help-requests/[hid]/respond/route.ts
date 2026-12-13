// POST /api/help-requests/[hid]/respond — owner: C
import { requireMember, requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { RespondHelpInput } from "@/lib/schemas/week3-help";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { helpRpcError, mapHelpMutation } from "../../_shared";

export const POST = handle(async (req: Request, ctx: Ctx<"hid">) => {
  const user = await requireUser();
  const hid = id.parse((await ctx.params).hid);
  const input = await parseBody(req, RespondHelpInput);
  // RLS limits this read to the invitee; even the requester cannot inspect it.
  const db = await createClient();
  const { data: invite, error: readError } = await db.from("help_requests").select("project_id, recipient_id").eq("id", hid).maybeSingle();
  if (readError) throw readError;
  if (!invite) throw new ApiError(404, "HELP_NOT_FOUND", "找不到這筆求助邀請");
  const { member } = await requireMember(invite.project_id, user);
  if (member.id !== invite.recipient_id) throw new ApiError(404, "HELP_NOT_FOUND", "找不到這筆求助邀請");
  const { data, error } = await createAdminClient().rpc("respond_week3_help", {
    p_request_id: hid, p_member_id: member.id, p_action: input.action,
  });
  if (error) helpRpcError(error);
  return json(mapHelpMutation(data));
});
