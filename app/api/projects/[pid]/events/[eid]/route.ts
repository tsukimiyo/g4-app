import { requireMember } from "@/lib/api/auth";
import { handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { EventAction } from "@/lib/schemas/week3-events";
import { createAdminClient } from "@/lib/supabase/admin";
import { eventDetail, eventRpcError, getEvent } from "../_shared";
export const GET = handle(async (_req: Request, ctx: Ctx<"pid" | "eid">) => {
  const params = await ctx.params;
  const pid = id.parse(params.pid);
  const { member } = await requireMember(pid);
  const db = createAdminClient();
  return json(await eventDetail(db, await getEvent(db, pid, id.parse(params.eid)), member.id));
});
export const POST = handle(async (req: Request, ctx: Ctx<"pid" | "eid">) => {
  const params = await ctx.params;
  const pid = id.parse(params.pid);
  const { member } = await requireMember(pid);
  const eid = id.parse(params.eid);
  const input = await parseBody(req, EventAction);
  const db = createAdminClient();
  await getEvent(db, pid, eid);
  const { error } = await db.rpc("mutate_week3_event", { p_event_id: eid, p_member_id: member.id, p_action: input.action,
    p_choice: "choice" in input ? input.choice : "", p_version: "version" in input ? input.version : 0 });
  if (error) eventRpcError(error);
  return json(await eventDetail(db, await getEvent(db, pid, eid), member.id));
});
