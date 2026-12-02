// PATCH / DELETE — owner: C | spec-changes #29, #31
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { UpdateMilestoneInput } from "@/lib/schemas/week2";
import { createAdminClient } from "@/lib/supabase/admin";
import { failMilestone, milestoneFromRow } from "../_shared";

export const PATCH = handle(async (req: Request, ctx: Ctx<"pid" | "mid">) => {
  const params = await ctx.params;
  const pid = id.parse(params.pid);
  await requireMember(pid);
  const mid = id.parse(params.mid);
  const input = await parseBody(req, UpdateMilestoneInput);
  const { data, error } = await createAdminClient().from("milestones").update({
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.startDate !== undefined ? { start_date: input.startDate } : {}),
    ...(input.endDate !== undefined ? { end_date: input.endDate } : {}),
  }).eq("project_id", pid).eq("id", mid).select("*").maybeSingle();
  if (error) failMilestone(error);
  if (!data) throw new ApiError(404, "MILESTONE_NOT_FOUND", "找不到這個里程碑");
  return json({ milestone: milestoneFromRow(data) });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx<"pid" | "mid">) => {
  const params = await ctx.params;
  const pid = id.parse(params.pid);
  const { member } = await requireMember(pid);
  const mid = id.parse(params.mid);
  const { error } = await createAdminClient().rpc("delete_week2_milestone", {
    p_project_id: pid, p_milestone_id: mid, p_member_id: member.id,
  });
  if (error) failMilestone(error);
  return json({ ok: true });
});
