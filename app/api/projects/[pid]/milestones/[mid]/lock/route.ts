// POST acquire / PATCH renew / DELETE release. owner: C | spec-changes #31
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { MilestoneLeaseResult, RenewMilestoneLockInput, ReleaseMilestoneLockInput } from "@/lib/schemas/week2";
import { createAdminClient } from "@/lib/supabase/admin";
import { failMilestone } from "../../_shared";

async function lease(req: Request, ctx: Ctx<"pid" | "mid">, action: "acquire" | "renew" | "release") {
  const params = await ctx.params;
  const pid = id.parse(params.pid);
  const { member } = await requireMember(pid);
  const mid = id.parse(params.mid);
  const input = action === "renew" ? await parseBody(req, RenewMilestoneLockInput) :
    action === "release" ? await parseBody(req, ReleaseMilestoneLockInput) : null;
  const { data, error } = await createAdminClient().rpc("week2_milestone_lease", {
    p_project_id: pid, p_milestone_id: mid, p_member_id: member.id, p_action: action,
    ...(input ? { p_lock_token: input.lockToken } : {}),
    ...(input && "idleMs" in input && typeof input.idleMs === "number" ? { p_idle_ms: input.idleMs } : {}),
  });
  if (error) failMilestone(error);
  const result = MilestoneLeaseResult.parse(data);
  if (result.state === "blocked") {
    throw new ApiError(409, "MILESTONE_LOCKED", `${result.editorName} 甇?蝺刻摩`, {
      lockedBy: result.lockedBy, editorName: result.editorName, expiresAt: result.expiresAt,
    });
  }
  if (result.state === "lost") throw new ApiError(409, "EDIT_LOCK_LOST", "蝺刻摩甈歇憭望?嚗???脣");
  return json(result);
}

export const POST = handle((req: Request, ctx: Ctx<"pid" | "mid">) => lease(req, ctx, "acquire"));
export const PATCH = handle((req: Request, ctx: Ctx<"pid" | "mid">) => lease(req, ctx, "renew"));
export const DELETE = handle((req: Request, ctx: Ctx<"pid" | "mid">) => lease(req, ctx, "release"));
