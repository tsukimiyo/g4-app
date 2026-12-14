// POST /api/checkins/[cid]/questions — 任何組員對別人的回報匿名提問
// owner: D（W2）｜spec-changes #37
// - 不能問自己的回報；同一人對同一筆回報只能問一次（409 ALREADY_ASKED）
// - 私下通知回報人（改寫後的文字，不含提問人身分）；不要求重新回報
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember, requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { bestEffort, notifyMembers } from "@/lib/notifications/notify";
import { neutralQuestion } from "@/lib/reviews/neutral";
import { AskQuestionInput, AskQuestionResult } from "@/lib/schemas/week2-reviews";
import { createAdminClient } from "@/lib/supabase/admin";

export const POST = handle(async (req: Request, ctx: Ctx<"cid">) => {
  const user = await requireUser();
  const cid = routeId((await ctx.params).cid);
  const db = createAdminClient();
  const found = await db
    .from("checkins")
    .select("id, project_id, member_id, progress, note, tasks(title)")
    .eq("id", cid)
    .maybeSingle();
  if (found.error) throw found.error;
  if (!found.data) throw new ApiError(404, "CHECKIN_NOT_FOUND", "找不到這筆回報");
  const checkin = found.data;
  const { member } = await requireMember(checkin.project_id, user);
  if (checkin.member_id === member.id) {
    throw new ApiError(400, "OWN_CHECKIN", "不能對自己的回報提問");
  }
  const input = await parseBody(req, AskQuestionInput);
  const title = checkin.tasks?.title ?? "任務";
  const neutral = await neutralQuestion(input.question, {
    taskTitle: title,
    progress: checkin.progress,
    note: checkin.note,
  });

  const inserted = await db
    .from("reviews")
    .insert({
      project_id: checkin.project_id,
      checkin_id: cid,
      checkin_member_id: checkin.member_id,
      reviewer_id: member.id,
      kind: "manual",
      round: 1,
      result: "question",
      question: input.question,
      neutral_question: neutral,
      reviewed_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (inserted.error?.code === "23505") {
    throw new ApiError(409, "ALREADY_ASKED", "你已經對這筆回報提問過了");
  }
  if (inserted.error) throw inserted.error;

  await bestEffort(() =>
    notifyMembers(db, checkin.project_id, [checkin.member_id], {
      kind: "review_question",
      title: `有組員對你在「${title}」的回報提出疑問`,
      body: neutral ?? input.question,
      link: `/p/${checkin.project_id}/report`,
    }),
  );
  return json(AskQuestionResult.parse({ reviewId: inserted.data.id }), 201);
});
