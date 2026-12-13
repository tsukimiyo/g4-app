// POST /api/projects/[pid]/drafts — 手動分配：建立空白草稿
// owner：C（W1）｜規格：docs/implementation-plan.md「Week 1 Core 的 API」
import { requireCreator, requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";
import { draftResponse, projectContext, routeId } from "@/app/api/drafts/_shared";

import { OpenWeek2DraftInput } from "@/lib/schemas/week2-division";
import { failWeek2Draft, week2Context, week2DraftResponse } from "@/app/api/drafts/_week2";

export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  const { user, member: currentMember } = await requireMember(pid);
  // Week 2 uses an explicit milestone + lease. Legacy bodyless clients are
  // allowed only on projects without milestones (also enforced by SQL).
  if (req.body !== null && (await req.clone().text()) !== "") {
    const input = await parseBody(req, OpenWeek2DraftInput);
    const db = createAdminClient();
    const context = await week2Context(db, pid, input.milestoneId);
    const { data, error } = await db.rpc("open_week2_draft", {
      p_project_id: pid, p_milestone_id: input.milestoneId,
      p_member_id: currentMember.id, p_lock_token: input.lockToken,
    });
    if (error) failWeek2Draft(error);
    return json(week2DraftResponse(data as Database["public"]["Tables"]["division_drafts"]["Row"], context), 201);
  }
  const { member } = await requireCreator(pid, user);
  const db = createAdminClient();
  // A legacy AI writer may not yet take the project lock; retry a version collision.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await db.rpc("create_manual_draft", {
      p_project_id: pid,
      p_member_id: member.id,
    });
    if (error?.code === "23505") continue;
    if (error) failWeek2Draft(error);
    const context = await projectContext(db, pid);
    return json(
      draftResponse(data as Database["public"]["Tables"]["division_drafts"]["Row"], context),
      201,
    );
  }
  throw new ApiError(409, "DRAFT_CHANGED", "草稿版本同時變更，請再試一次");
});
