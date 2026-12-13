// GET /api/projects/[pid]/coordination — 個人頁最上方的「需要協調」（全組可看）
// owner: D（12/8 組上決議；Week 3 改成讀 events 表，spec-changes #44、#45）
// 先跑一次這個專題的事件同步（lib/events/machine.ts 的 syncEvents：新開、自動結束），
// 再回傳還沒結束、還沒寄信的事件；和 C 的 /api/projects/[pid]/events 是同一張表。
// 只回傳任務與負責人，永遠不回傳檢查人或疑問原文。轉紅色、寄信由排程負責，這裡只讀。
import { routeId } from "@/app/api/drafts/_shared";
import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { syncEvents } from "@/lib/events/machine";
import { eventDeadline } from "@/lib/rules/event-rules";
import { CoordinationList, type CoordinationEvent } from "@/lib/schemas/week2-coordination";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  await requireMember(pid);
  const db = createAdminClient();
  await syncEvents(db, Date.now(), pid);

  const { data, error } = await db
    .from("events")
    .select(
      "id, task_id, reason, source_key, coordinator_id, started_at, red_at, tasks!events_task_fkey(title, milestone_id, milestones!tasks_milestone_project_fkey(name), task_assignees(member_id, members(display_name)))",
    )
    .eq("project_id", pid)
    .is("resolved_at", null)
    .is("emailed_at", null);
  if (error) throw error;

  // 事件聊天室：個人頁「前往協調聊天室」直接連過去
  const ids = (data ?? []).map((e) => e.id);
  const channels = ids.length
    ? await db.from("channels").select("id, event_id").in("event_id", ids)
    : { data: [], error: null };
  if (channels.error) throw channels.error;
  const channelOf = new Map((channels.data ?? []).map((c) => [c.event_id, c.id]));

  const events: CoordinationEvent[] = [];
  for (const e of data ?? []) {
    const task = e.tasks;
    if (!task?.milestone_id) continue;
    const deadline = eventDeadline({
      startedAt: Date.parse(e.started_at),
      redAt: e.red_at === null ? null : Date.parse(e.red_at),
      resolvedAt: null,
      emailedAt: null,
    });
    if (deadline === null) continue;
    events.push({
      key: e.source_key,
      reason: e.reason as CoordinationEvent["reason"],
      taskId: e.task_id,
      taskTitle: task.title,
      milestoneId: task.milestone_id,
      milestoneName: task.milestones?.name ?? "",
      assignees: task.task_assignees.map((a) => ({
        memberId: a.member_id,
        displayName: a.members?.display_name ?? "組員",
      })),
      startedAt: new Date(Date.parse(e.started_at)).toISOString(),
      deadlineAt: new Date(deadline).toISOString(),
      eventId: e.id,
      severity: e.red_at === null ? "orange" : "red",
      coordinatorId: e.coordinator_id,
      channelId: channelOf.get(e.id) ?? null,
    });
  }
  events.sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt));
  return json(CoordinationList.parse({ events }));
});
