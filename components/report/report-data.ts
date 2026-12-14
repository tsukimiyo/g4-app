// owner: A | Use C's existing checkin API; no client-side review assignment.
import { postJson } from "@/lib/api-client";
import { canRecheck } from "@/components/review/review-model";
import { RecheckInput } from "@/lib/schemas/week2-reviews";
import { loadPublicCheckin, loadReviewInbox } from "@/components/review/review-data";
import { loadDashboard, demoMembers } from "@/components/dashboard/dashboard-data";
import { isTaskLocked } from "@/components/dashboard/dashboard-model";
import { isMilestoneDemo } from "@/components/milestone/milestone-data";
import { createClient } from "@/lib/supabase/client";
import { SubmitCheckinInput } from "@/lib/schemas/week2-checkins";
import { saveMockWeek2Checkin } from "@/components/division/week2-mock-division";
import { addReview, pendingRereport } from "@/components/review/mock-review";
import { clearMockDeadlineCheck } from "@/components/dashboard/mock-deadline-check";
import { reportKind, requiresReportNote } from "./report-model";

export async function loadReport(
  pid: string,
  taskId: string,
  memberId: string,
  kind: string,
  reviewId = "",
) {
  const dashboard = await loadDashboard(pid, memberId, false);
  const demo = isMilestoneDemo(pid);
  let previous: { id: string; question: string; dueAt: string | null } | null = null;
  if (reviewId) {
    if (demo) {
      previous = pendingRereport(pid, reviewId, memberId, taskId);
      if (!previous.dueAt || Date.parse(previous.dueAt) <= Date.now())
        throw new Error("已超過重新回報期限。");
    } else {
      const inbox = await loadReviewInbox(pid);
      const q = inbox.questions.find((q) => q.reviewId === reviewId);
      if (!q || !canRecheck(q)) throw new Error("找不到有效的重新回報項目。");
      const original = await loadPublicCheckin(pid, q.checkinId, true);
      if (!original) throw new Error("找不到原始回報。");
      taskId = original.task_id;
      previous = { id: q.checkinId, question: q.question, dueAt: q.recheckDueAt };
    }
  }
  const task = dashboard.tasks.find((item) => item.id === taskId);
  if (!task || !task.milestoneId) throw new Error("找不到你的生效任務，請返回個人頁面。");
  // 完工的任務在 Milestone 結束之前都可以再回報（12/14 組上決議）
  if (isTaskLocked(task) && !previous) throw new Error("Milestone 已結束，這項任務已完工。");
  let member;
  if (isMilestoneDemo(pid)) {
    member = demoMembers.find((item) => item.id === memberId);
  } else {
    const db = createClient();
    const {
      data: { user },
      error: authError,
    } = await db.auth.getUser();
    if (authError || !user) throw new Error("請先登入。");
    const { data, error } = await db
      .from("members")
      .select("id, display_name, color")
      .eq("project_id", pid)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error || !data) throw new Error("無法確認組員身分。");
    member = { id: data.id, displayName: data.display_name, color: data.color };
  }
  if (!member) throw new Error("找不到組員。");
  return { task, member, kind: reportKind(task, kind), previous };
}
export type ReportData = Awaited<ReturnType<typeof loadReport>>;

export async function submitReport(
  pid: string,
  data: ReportData,
  progress: number,
  note: string,
  requestId: string,
) {
  if (requiresReportNote(data.task, Boolean(data.previous)) && !note.trim())
    throw new Error("請填寫近況說明。");
  const recheck = data.previous ? RecheckInput.parse({ progress, note, requestId }) : null;
  if (recheck && data.previous && !isMilestoneDemo(pid)) {
    await postJson(`/api/checkins/${encodeURIComponent(data.previous.id)}/recheck`, recheck);
    return;
  }
  const input = SubmitCheckinInput.parse({
    taskId: data.task.id,
    progress,
    kind: data.kind,
    note: note.trim() || null,
    requestId,
  });
  if (isMilestoneDemo(pid)) {
    // Mock has no review scheduler. Save the note separately for future demo review UI.
    const storageKey = `g4-app:demo:checkin:${requestId}`;
    if (sessionStorage.getItem(storageKey)) return;
    saveMockWeek2Checkin(data.task.milestoneId!, input.taskId, data.member.id, input.progress);
    addReview(
      pid,
      {
        id: requestId,
        taskId: input.taskId,
        memberId: data.member.id,
        progress: input.progress,
        note: input.note ?? "",
      },
      data.previous?.id,
    );
    if (!data.previous) clearMockDeadlineCheck(input.taskId);
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        ...input,
        memberId: data.member.id,
        milestoneId: data.task.milestoneId,
        createdAt: new Date().toISOString(),
      }),
    );
    return;
  }
  await postJson("/api/checkins", input);
}
