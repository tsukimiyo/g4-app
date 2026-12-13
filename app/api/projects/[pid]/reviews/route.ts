// GET /api/projects/[pid]/reviews — 我要檢查的回報、別人對我的回報提出的疑問
// owner: D（W2）｜spec-changes #37
// reviews 表前端完全讀不到；這裡只回傳白名單欄位，永遠不回傳 reviewer_id 或疑問原文以外的檢查人資訊。
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { ReviewInbox } from "@/lib/schemas/week2-reviews";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  const { member } = await requireMember(pid);
  const db = createAdminClient();

  const [assigned, received, members] = await Promise.all([
    db
      .from("reviews")
      .select("id, round, created_at, checkin_id")
      .eq("project_id", pid)
      .eq("reviewer_id", member.id)
      .eq("kind", "assigned")
      .is("result", null)
      .order("created_at"),
    db
      .from("reviews")
      .select(
        "id, kind, round, checkin_id, question, neutral_question, reviewed_at, recheck_due_at",
      )
      .eq("project_id", pid)
      .eq("checkin_member_id", member.id)
      .eq("result", "question")
      .order("reviewed_at", { ascending: false })
      .limit(50),
    db.from("members").select("id, display_name").eq("project_id", pid),
  ]);
  if (assigned.error) throw assigned.error;
  if (received.error) throw received.error;
  if (members.error) throw members.error;
  const names = new Map((members.data ?? []).map((m) => [m.id, m.display_name]));

  const checkinIds = [
    ...new Set([...(assigned.data ?? []), ...(received.data ?? [])].map((r) => r.checkin_id)),
  ];
  // 疑問開的需要協調事件（round 2 = disputed、round 1 逾期沒重新回報 = missed）結束了 → 不用再處理
  const eventKeys = (received.data ?? []).flatMap((r) => [
    `disputed:${r.checkin_id}`,
    `missed:${r.checkin_id}`,
  ]);
  const none = { data: [], error: null };
  const [checkins, rechecked, closedEvents] = await Promise.all([
    checkinIds.length
      ? db
          .from("checkins")
          .select(
            "id, task_id, member_id, progress, note, kind, created_at, parent_checkin_id, tasks(title)",
          )
          .in("id", checkinIds)
      : none,
    checkinIds.length
      ? db.from("checkins").select("parent_checkin_id").in("parent_checkin_id", checkinIds)
      : none,
    eventKeys.length
      ? db
          .from("events")
          .select("source_key")
          .eq("project_id", pid)
          .in("source_key", eventKeys)
          .or("resolved_at.not.is.null,emailed_at.not.is.null")
      : none,
  ]);
  if (checkins.error) throw checkins.error;
  if (rechecked.error) throw rechecked.error;
  if (closedEvents.error) throw closedEvents.error;
  const byId = new Map((checkins.data ?? []).map((c) => [c.id, c]));
  const recheckedIds = new Set((rechecked.data ?? []).map((c) => c.parent_checkin_id));

  // 我要檢查的回報：同一項任務的歷次回報、第一輪的疑問各一次查完，不要一筆一筆問
  const pending = (assigned.data ?? []).flatMap((r) => byId.get(r.checkin_id) ?? []);
  const parentIds = pending.flatMap((c) => c.parent_checkin_id ?? []);
  const [history, firstRounds] = await Promise.all([
    pending.length
      ? db
          .from("checkins")
          .select("task_id, progress, created_at")
          .in("task_id", [...new Set(pending.map((c) => c.task_id))])
          .order("created_at", { ascending: false })
      : none,
    parentIds.length
      ? db
          .from("reviews")
          .select("checkin_id, question, neutral_question")
          .in("checkin_id", parentIds)
          .eq("kind", "assigned")
      : none,
  ]);
  if (history.error) throw history.error;
  if (firstRounds.error) throw firstRounds.error;
  const questionOf = new Map(
    (firstRounds.data ?? []).map((f) => [f.checkin_id, f.neutral_question ?? f.question]),
  );

  const toReview = (assigned.data ?? []).flatMap((r) => {
    const c = byId.get(r.checkin_id);
    if (!c) return [];
    // 新到舊排序，第一筆比這次早的就是上一次回報
    const previous = (history.data ?? []).find(
      (h) => h.task_id === c.task_id && h.created_at < c.created_at,
    );
    return [
      {
        reviewId: r.id,
        round: r.round,
        createdAt: r.created_at,
        // 第二輪：附上第一輪的疑問（改寫後的文字），讓檢查人對照重新回報的說明
        previousQuestion: (c.parent_checkin_id && questionOf.get(c.parent_checkin_id)) || null,
        checkin: {
          id: c.id,
          taskId: c.task_id,
          taskTitle: c.tasks?.title ?? "",
          memberId: c.member_id,
          memberName: names.get(c.member_id) ?? "已退出的組員",
          progress: c.progress,
          previousProgress: previous?.progress ?? null,
          note: c.note,
          kind: c.kind,
          createdAt: c.created_at,
        },
      },
    ];
  });

  const closedKeys = new Set((closedEvents.data ?? []).map((e) => e.source_key));

  const questions = (received.data ?? []).flatMap((r) => {
    const c = byId.get(r.checkin_id);
    if (!c || !r.question || !r.reviewed_at) return [];
    return [
      {
        reviewId: r.id,
        checkinId: r.checkin_id,
        taskId: c.task_id,
        taskTitle: c.tasks?.title ?? "",
        source: r.kind,
        round: r.round,
        question: r.neutral_question ?? r.question,
        reviewedAt: r.reviewed_at,
        recheckDueAt: r.recheck_due_at,
        rechecked: recheckedIds.has(r.checkin_id),
        closed:
          closedKeys.has(`disputed:${r.checkin_id}`) || closedKeys.has(`missed:${r.checkin_id}`),
      },
    ];
  });

  return json(ReviewInbox.parse({ toReview, questions }));
});
