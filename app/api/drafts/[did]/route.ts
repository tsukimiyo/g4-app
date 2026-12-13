// PATCH /api/drafts/[did] — 儲存草稿調整並重跑規則檢查
// owner：C（W1）｜規格：docs/implementation-plan.md「Week 1 Core 的 API」
import { requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { UpdateWeek2DraftInput } from "@/lib/schemas/week2-division";
import { checkWeek2Tasks, failWeek2Draft, readDraftForDispatch, week2Context, week2DraftResponse } from "@/app/api/drafts/_week2";
import { UpdateDraftInput } from "@/lib/schemas/api";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";
import {
  checkTaskIntegrity,
  draftResponse,
  loadDraft,
  projectContext,
  routeId,
} from "@/app/api/drafts/_shared";

export const PATCH = handle(async (req: Request, ctx: Ctx<"did">) => {
  const user = await requireUser();
  const did = routeId((await ctx.params).did);
  const db = createAdminClient();
  const current = await readDraftForDispatch(db, did, user);
  if (current.row.milestone_id !== null) {
    const { row, member } = current;
    if (row.status !== "draft") throw new ApiError(409, "DRAFT_LOCKED", "草稿已生效，不能編輯");
    const input = await parseBody(req, UpdateWeek2DraftInput);
    const context = await week2Context(db, row.project_id, row.milestone_id!);
    await checkWeek2Tasks(db, row, input.tasks, context);
    const { data, error } = await db.rpc("update_week2_draft", {
      p_draft_id: did, p_member_id: member.id, p_lock_token: input.lockToken,
      p_expected_updated_at: input.expectedUpdatedAt, p_tasks: input.tasks,
      p_open_questions: input.openQuestions ?? row.open_questions,
    });
    if (error) failWeek2Draft(error);
    return json(week2DraftResponse(data as Database["public"]["Tables"]["division_drafts"]["Row"], context));
  }
  const { row, member } = await loadDraft(db, did, user);
  const input = await parseBody(req, UpdateDraftInput);
  const context = await projectContext(db, row.project_id);
  await checkTaskIntegrity(db, row, input.tasks, context.members);
  const { data, error } = await db.rpc("update_division_draft", {
    p_draft_id: did,
    p_member_id: member.id,
    p_expected_updated_at: row.updated_at,
    p_tasks: input.tasks,
    p_open_questions: input.openQuestions ?? row.open_questions,
  });
  if (error) failWeek2Draft(error);
  return json(
    draftResponse(data as Database["public"]["Tables"]["division_drafts"]["Row"], context),
  );
});
