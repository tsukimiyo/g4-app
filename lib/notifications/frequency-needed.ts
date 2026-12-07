// owner: D | 分工生效後提醒負責人設定回報頻率（12/8 組上決議；設定前不能回報）
import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { notifyMembers } from "./notify";

type Db = ReturnType<typeof createAdminClient>;

/**
 * 這個 Milestone 裡還沒設定回報頻率的任務 → 通知每位負責人一次（送出分工的人自己也要）。
 * 同一次生效（draftId）重跑不會重複通知。回傳通知了幾位。
 */
export async function notifyFrequencyNeeded(
  db: Db,
  {
    projectId,
    milestoneId,
    milestoneName,
    draftId,
  }: {
    projectId: string;
    milestoneId: string;
    milestoneName: string;
    draftId: string;
  },
): Promise<number> {
  const { data, error } = await db
    .from("tasks")
    .select("id, task_assignees(member_id)")
    .eq("milestone_id", milestoneId)
    .is("report_every_days", null)
    .lt("progress", 100);
  if (error) throw error;
  const counts = new Map<string, number>();
  for (const task of data ?? []) {
    for (const a of task.task_assignees)
      counts.set(a.member_id, (counts.get(a.member_id) ?? 0) + 1);
  }
  let sent = 0;
  for (const [memberId, count] of counts) {
    sent += await notifyMembers(db, projectId, [memberId], {
      kind: "frequency_needed",
      title: `請設定「${milestoneName}」的回報頻率`,
      body: `你有 ${count} 項任務還沒設定，設定後才能回報。`,
      link: `/p/${projectId}/milestones/${milestoneId}/division/frequency`,
      dedupeKey: `frequency_needed:${draftId}`,
    });
  }
  return sent;
}

/**
 * 設定頻率之後：這項任務的負責人（共同負責也算）如果在這個 Milestone 已經沒有沒設頻率的任務，
 * 把他們的「請設定回報頻率」通知標成已讀，導覽列的未讀數才會消失。
 */
export async function resolveFrequencyNeeded(db: Db, taskId: string): Promise<void> {
  const { data: task, error } = await db
    .from("tasks")
    .select("project_id, milestone_id, task_assignees(member_id)")
    .eq("id", taskId)
    .maybeSingle();
  if (error) throw error;
  if (!task?.milestone_id) return;
  const link = `/p/${task.project_id}/milestones/${task.milestone_id}/division/frequency`;
  for (const { member_id: memberId } of task.task_assignees) {
    const remaining = await db
      .from("tasks")
      .select("id, task_assignees!inner(member_id)", { count: "exact", head: true })
      .eq("milestone_id", task.milestone_id)
      .is("report_every_days", null)
      .lt("progress", 100)
      .eq("task_assignees.member_id", memberId);
    if (remaining.error) throw remaining.error;
    if ((remaining.count ?? 0) > 0) continue;
    const r = await db
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("member_id", memberId)
      .eq("kind", "frequency_needed")
      .eq("link", link)
      .is("read_at", null);
    if (r.error) throw r.error;
  }
}
