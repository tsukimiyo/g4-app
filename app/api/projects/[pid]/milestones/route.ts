// POST — create milestone. owner: C | spec-changes #29, #31
import { requireMember } from "@/lib/api/auth";
import { handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { CreateMilestoneInput } from "@/lib/schemas/week2";
import { createAdminClient } from "@/lib/supabase/admin";
import { failMilestone, milestoneFromRow } from "./_shared";

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const input = await parseBody(req, CreateMilestoneInput);
  const { data, error } = await createAdminClient().from("milestones").insert({
    project_id: pid, created_by: member.id, name: input.name,
    start_date: input.startDate, end_date: input.endDate,
  }).select("*").single();
  if (error) failMilestone(error);
  return json({ milestone: milestoneFromRow(data) }, 201);
});
