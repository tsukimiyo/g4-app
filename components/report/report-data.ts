// owner: A | Use C's existing checkin API; no client-side review assignment.
import { z } from "zod";
import { loadDashboard, demoMembers } from "@/components/dashboard/dashboard-data";
import { isMilestoneDemo } from "@/components/milestone/milestone-data";
import { createClient } from "@/lib/supabase/client";
import { SubmitCheckinInput } from "@/lib/schemas/week2-checkins";
import { saveMockWeek2Checkin } from "@/components/division/week2-mock-division";
import { addReview, pendingRereport } from "@/components/review/mock-review";
import { reportKind } from "./report-model";

export async function loadReport(
  pid: string,
  taskId: string,
  memberId: string,
  kind: string,
  reviewId = "",
) {
  const dashboard = await loadDashboard(pid, memberId);
  const task = dashboard.tasks.find((item) => item.id === taskId);
  if (!task || !task.milestoneId) throw new Error("找不到你的生效任務，請返回個人頁面。");
  const previous = reviewId ? pendingRereport(pid, reviewId, memberId, taskId) : null;
  if (task.progress === 100 && !previous) throw new Error("此任務已完工。");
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
    saveMockWeek2Checkin(
      data.task.milestoneId!,
      input.taskId,
      data.member.id,
      input.progress,
      Boolean(data.previous),
    );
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
  const response = await fetch("/api/checkins", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = z
      .object({ error: z.object({ message: z.string() }) })
      .safeParse(await response.json().catch(() => null));
    throw new Error(body.success ? body.data.error.message : "回報失敗，請稍後重試。");
  }
}
