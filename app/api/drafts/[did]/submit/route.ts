// POST /api/drafts/[did]/submit — 送出全組確認
// owner：C（W1）｜規格：docs/implementation-plan.md「Week 1 Core 的 API」
import { requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { SubmitWeek2DraftInput, Week2SubmitResult } from "@/lib/schemas/week2-division";
import { checkWeek2Tasks, failWeek2Draft, readDraftForDispatch, week2Context, week2BlockingWarnings } from "@/app/api/drafts/_week2";
import { notifyProjectEach, bestEffort } from "@/lib/notifications/notify";
import { loadAssignments } from "@/lib/notifications/assignments";
import { divisionBody, myTaskChanges, type Assignments } from "@/lib/notifications/task-changes";
import { notifyFrequencyNeeded } from "@/lib/notifications/frequency-needed";
import { ConfirmResult } from "@/lib/schemas/api";
import { syncEventsSoon } from "@/lib/events/sync";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkTaskIntegrity,
  draftFromRow,
  loadDraft,
  projectContext,
  routeId,
  warningsFor,
} from "@/app/api/drafts/_shared";

export const POST = handle(async (req: Request, ctx: Ctx<"did">) => {
  const user = await requireUser();
  const did = routeId((await ctx.params).did);
  const db = createAdminClient();
  const current = await readDraftForDispatch(db, did, user);
  if (current.row.milestone_id !== null) {
    const { row, member } = current;
    if (row.status !== "draft") throw new ApiError(409, "DRAFT_LOCKED", "草稿已生效，不能編輯");
    const input = await parseBody(req, SubmitWeek2DraftInput);
    const context = await week2Context(db, row.project_id, row.milestone_id!);
    const draft = draftFromRow(row);
    await checkWeek2Tasks(db, row, draft.tasks, context);
    const warnings = week2BlockingWarnings(draft.tasks, context);
    if (warnings.length || !draft.tasks.length)
      throw new ApiError(409, "DRAFT_HAS_WARNINGS", "請先處理必須修正的分工警告並新增任務", { warnings });
    // 通知內文要寫出每個人多了／少了哪些任務：先記下生效前的分配（讀取失敗就當作沒有）
    let before: Assignments = new Map();
    await bestEffort(async () => {
      before = await loadAssignments(db, row.milestone_id!);
    });
    const { data, error } = await db.rpc("activate_week2_draft", {
      p_draft_id: did, p_member_id: member.id, p_lock_token: input.lockToken,
      p_expected_updated_at: input.expectedUpdatedAt,
      p_expected_milestone_updated_at: context.milestone.updated_at,
      p_expected_members: context.members.map(m => m.id),
    });
    if (error) failWeek2Draft(error);
    const result = Week2SubmitResult.parse(data);
    syncEventsSoon(row.project_id);
    // Activation is committed; a notification failure must not turn this into an error response.
    await bestEffort(async () => {
      const after = await loadAssignments(db, result.milestoneId);
      await notifyProjectEach(
        db,
        row.project_id,
        {
          kind: "division_activated",
          title: `${member.display_name} 更新了「${context.milestone.name}」的分工`,
          link: `/p/${row.project_id}/milestones/${result.milestoneId}`,
          excludeMemberId: member.id,
        },
        (memberId) => divisionBody(myTaskChanges(before, after, memberId)),
      );
    });
    await bestEffort(() =>
      notifyFrequencyNeeded(db, {
        projectId: row.project_id,
        milestoneId: result.milestoneId,
        milestoneName: context.milestone.name,
        draftId: result.draftId,
      }),
    );
    return json(result);
  }
  const { row, member } = await loadDraft(db, did, user);
  const context = await projectContext(db, row.project_id);
  if (context.members.length < context.project.member_count) {
    throw new ApiError(409, "MEMBERS_NOT_JOINED", "組員尚未全部加入");
  }
  const draft = draftFromRow(row);
  await checkTaskIntegrity(db, row, draft.tasks, context.members);
  const warnings = warningsFor(draft.tasks, context);
  if (warnings.length)
    throw new ApiError(409, "DRAFT_HAS_WARNINGS", "請先處理所有分工警告", { warnings });
  const { data, error } = await db.rpc("submit_division_draft", {
    p_draft_id: did,
    p_member_id: member.id,
    p_expected_updated_at: row.updated_at,
    p_expected_members: context.members.map((m) => m.id),
    p_expected_final_deadline: context.project.final_deadline,
  });
  if (error) failWeek2Draft(error);
  return json(ConfirmResult.parse(data));
});
