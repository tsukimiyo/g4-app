// POST /api/reviews/[rid] — 檢查人送出結果：沒問題／有疑問（一句話）
// owner: D（W2）｜spec-changes #37
// - 只有被分配的檢查人能送；別人（包含回報人）一律 404，不透露這筆檢查存在
// - 第一輪有疑問 → 私下通知回報人，2 天內重新回報（重新回報會分給另一位檢查人）
// - 第二輪（重新回報後）仍有疑問 → 通知全組；個人頁最上方顯示「需要協調」（24 小時倒數，Week 3 開放按鈕）
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember, requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { bestEffort, notifyMembers, notifyProject } from "@/lib/notifications/notify";
import { neutralQuestion } from "@/lib/reviews/neutral";
import { RECHECK_WINDOW_MS } from "@/lib/rules/report-schedule";
import { ReviewResult, ReviewResultInput } from "@/lib/schemas/week2-reviews";
import { syncEventsSoon } from "@/lib/events/sync";
import { createAdminClient } from "@/lib/supabase/admin";

export const POST = handle(async (req: Request, ctx: Ctx<"rid">) => {
  const user = await requireUser();
  const rid = routeId((await ctx.params).rid);
  const db = createAdminClient();
  const found = await db
    .from("reviews")
    .select(
      "id, project_id, reviewer_id, kind, round, result, checkin_member_id, checkins!reviews_checkin_fkey(progress, note, tasks(title))",
    )
    .eq("id", rid)
    .maybeSingle();
  if (found.error) throw found.error;
  const notFound = new ApiError(404, "REVIEW_NOT_FOUND", "找不到這筆檢查");
  if (!found.data) throw notFound;
  const review = found.data;
  const { member } = await requireMember(review.project_id, user);
  if (review.reviewer_id !== member.id || review.kind !== "assigned") throw notFound;
  if (review.result !== null) throw new ApiError(409, "ALREADY_REVIEWED", "這筆檢查已經送出");

  const input = await parseBody(req, ReviewResultInput);
  const now = new Date();
  const checkin = review.checkins;
  const title = checkin?.tasks?.title ?? "任務";
  const patch =
    input.result === "ok"
      ? { result: "ok", reviewed_at: now.toISOString() }
      : {
          result: "question",
          question: input.question,
          neutral_question: await neutralQuestion(
            input.question,
            checkin ? { taskTitle: title, progress: checkin.progress, note: checkin.note } : null,
          ),
          reviewed_at: now.toISOString(),
          recheck_due_at:
            review.round === 1 ? new Date(now.getTime() + RECHECK_WINDOW_MS).toISOString() : null,
        };
  const updated = await db
    .from("reviews")
    .update(patch)
    .eq("id", rid)
    .is("result", null)
    .select("id, neutral_question, question")
    .maybeSingle();
  if (updated.error) throw updated.error;
  if (!updated.data) throw new ApiError(409, "ALREADY_REVIEWED", "這筆檢查已經送出");

  syncEventsSoon(review.project_id);
  if (input.result === "question") {
    const shown = updated.data.neutral_question ?? updated.data.question ?? "";
    const pid = review.project_id;
    await bestEffort(async () => {
      if (review.round === 1) {
        await notifyMembers(db, pid, [review.checkin_member_id], {
          kind: "review_question",
          title: `你在「${title}」的回報有一個疑問`,
          body: `${shown}\n請在 2 天內重新回報。`,
          link: `/p/${pid}/report`,
        });
      } else {
        await notifyMembers(db, pid, [review.checkin_member_id], {
          kind: "review_question",
          title: `你在「${title}」的重新回報仍有疑問`,
          body: shown,
          link: `/p/${pid}/report`,
        });
        await notifyProject(db, pid, {
          kind: "recheck_disputed",
          title: `需要協調：「${title}」重新回報後仍有疑問`,
          body: "兩位組員檢查後都有疑問，需要有人出來協調。詳情在個人頁最上方。",
          link: `/p/${pid}/personal`,
          excludeMemberId: review.checkin_member_id,
        });
      }
    });
  }

  return json(ReviewResult.parse({ reviewId: rid, result: input.result }));
});
