// owner: D | 分工生效後提醒負責人看一下回報頻率（12/8 組上決議）
// 12/13：生效時資料庫已先套用建議頻率（migration week3_demo_fixes），24 小時內可以改，之後鎖住。
// 所以通知改成「已套用建議頻率，24 小時內可以修改」，只通知這次生效新建立（24 小時內）的任務。
import "server-only";
import { FREQUENCY_EDIT_MS } from "@/lib/rules/suggest-frequency";
import type { createAdminClient } from "@/lib/supabase/admin";
import { notifyMembers } from "./notify";

type Db = ReturnType<typeof createAdminClient>;

/**
 * 這個 Milestone 裡 24 小時內新建立、還沒完工的任務 → 通知每位負責人一次（送出分工的人自己也要）。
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
    .gte("created_at", new Date(Date.now() - FREQUENCY_EDIT_MS).toISOString())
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
      title: `「${milestoneName}」已套用建議的回報頻率`,
      body: `你有 ${count} 項新任務，24 小時內可以修改回報頻率，之後就固定了。回報日當天 23:59 前回報。`,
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
