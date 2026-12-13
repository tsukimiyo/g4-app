// PATCH / DELETE — owner: C（12/8 組上決議由 D 補規則與通知）| spec-changes #29, #31
import { requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { bestEffort, notifyProject, notifyProjectEach } from "@/lib/notifications/notify";
import { loadAssignments } from "@/lib/notifications/assignments";
import { milestoneBody, myTaskChanges, type Assignments } from "@/lib/notifications/task-changes";
import { shortDate } from "@/lib/format-time";
import { id } from "@/lib/schemas/common";
import { UpdateMilestoneInput } from "@/lib/schemas/week2";
import { syncEventsSoon } from "@/lib/events/sync";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";
import { failMilestone, milestoneFromRow } from "../_shared";

type MilestoneRow = Database["public"]["Tables"]["milestones"]["Row"];
type UpdateArgs = Database["public"]["Functions"]["update_week2_milestone"]["Args"];

/**
 * 修改名稱／起訖日（組員都可以；有人正在編輯分工時 409 MILESTONE_EDITING）
 * - 截止日往前：截止日超過新截止日的任務，截止日改成新的截止日（clampedTasks = 改了幾項）
 * - 截止日往後、改開始日、改名稱：任務不動
 * - 通知全組（修改的人除外）
 */
export const PATCH = handle(async (req: Request, ctx: Ctx<"pid" | "mid">) => {
  const params = await ctx.params;
  const pid = id.parse(params.pid);
  const { member } = await requireMember(pid);
  const mid = id.parse(params.mid);
  const input = await parseBody(req, UpdateMilestoneInput);
  const db = createAdminClient();
  // null = 不改這個欄位；產生的型別不會標 SQL 參數可為 null，所以這裡轉型
  const args = {
    p_project_id: pid,
    p_milestone_id: mid,
    p_member_id: member.id,
    p_name: input.name ?? null,
    p_start_date: input.startDate ?? null,
    p_end_date: input.endDate ?? null,
  } as unknown as UpdateArgs;
  // 截止日可能提前：先記下任務原本的截止日，通知才能寫出「你負責的…改成…」
  let before: Assignments = new Map();
  if (input.endDate !== undefined)
    await bestEffort(async () => {
      before = await loadAssignments(db, mid);
    });
  const { data, error } = await db.rpc("update_week2_milestone", args);
  if (error) failMilestone(error);
  const result = data as unknown as { milestone: MilestoneRow; clampedTasks: number };
  const milestone = milestoneFromRow(result.milestone);
  if (result.clampedTasks > 0) syncEventsSoon(pid);
  const changes = [
    input.name !== undefined && `名稱改為「${milestone.name}」`,
    (input.startDate !== undefined || input.endDate !== undefined) &&
      `期間改為 ${shortDate(milestone.startDate)} ～ ${shortDate(milestone.endDate)}`,
    result.clampedTasks > 0 && `${result.clampedTasks} 項任務的截止日跟著提前`,
  ].filter(Boolean);
  const general = changes.join("，") || null;
  await bestEffort(async () => {
    const after = result.clampedTasks > 0 ? await loadAssignments(db, mid) : before;
    await notifyProjectEach(
      db,
      pid,
      {
        kind: "milestone_updated",
        title: `${member.display_name} 修改了 Milestone「${milestone.name}」`,
        link: `/p/${pid}/milestones/${mid}`,
        excludeMemberId: member.id,
      },
      (memberId) => milestoneBody(myTaskChanges(before, after, memberId), general),
    );
  });
  return json({ milestone, clampedTasks: result.clampedTasks });
});

/** 只能刪除還沒有任務的 Milestone（有任務 → 409 MILESTONE_HAS_TASKS）；刪除後通知全組 */
export const DELETE = handle(async (_req: Request, ctx: Ctx<"pid" | "mid">) => {
  const params = await ctx.params;
  const pid = id.parse(params.pid);
  const { member } = await requireMember(pid);
  const mid = id.parse(params.mid);
  const db = createAdminClient();
  const before = await db
    .from("milestones")
    .select("name")
    .eq("id", mid)
    .eq("project_id", pid)
    .maybeSingle();
  if (before.error) throw before.error;
  if (!before.data) throw new ApiError(404, "MILESTONE_NOT_FOUND", "找不到這個里程碑");
  const name = before.data.name;
  const { error } = await db.rpc("delete_week2_milestone", {
    p_project_id: pid,
    p_milestone_id: mid,
    p_member_id: member.id,
  });
  if (error) failMilestone(error);
  await bestEffort(() =>
    notifyProject(db, pid, {
      kind: "milestone_deleted",
      title: `${member.display_name} 刪除了 Milestone「${name}」`,
      link: `/p/${pid}/milestones`,
      excludeMemberId: member.id,
    }),
  );
  return json({ ok: true });
});
