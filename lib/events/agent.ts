// owner: D | 事件與 E 的 AI 串接（spec-changes #44、#45；docs/ai-usage.md #5、#6、#7）。只能在權限檢查之後、用 admin client 呼叫。
//
// - generateEventProposals：轉紅色時、事件聊天室打 @AI 時 → E 的 proposeEventPlans() → C 的 publish_week3_proposals
//   （版本 CAS：中間有新版就不覆蓋；@AI 只有最新一則的結果會寫入，比較早的晚完成就丟掉）
// - prepareAdoptedDraft：方案過半採用後 → 用一般的編輯鎖流程打開這個 Milestone 的草稿 → E 的 applyEventProposal()
//   → 檢查 → 存草稿 → C 的 link_week3_event_draft → 放開鎖。有人正在編輯分工時先不做，排程之後再試
// - summarizeEvent：協調結束、或有人協調過的事件轉紅色時 → E 的 summarizeCoordination() → events.ai_summary
// AI 失敗一律不影響事件本身：方案沒出來可以在聊天室打 @AI 重試；摘要沒出來就不顯示。
import "server-only";
import { nanoid } from "nanoid";
import { checkWeek2Tasks, week2Context } from "@/app/api/drafts/_week2";
import { draftFromRow } from "@/app/api/drafts/_shared";
import { applyEventProposal } from "@/lib/agent/clean-event-proposals";
import { summarizeCoordination } from "@/lib/agent/coordination-summary";
import type { EventReason } from "@/lib/agent/event-card";
import { proposeEventPlans, type ProposeEventPlansInput } from "@/lib/agent/event-proposals";
import type { EventChatMessage, ReportHistoryEntry } from "@/lib/agent/format-event-chat";
import { EventProposalContent } from "@/lib/agent/schemas/event-proposals";
import { rankAvailability } from "@/lib/rules/availability";
import { AI_NOTICES, agentMention, isAiNotice } from "@/lib/rules/event-rules";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/types";
import { todayInTaipei } from "@/lib/time";

type Db = ReturnType<typeof createAdminClient>;
type EventRow = Database["public"]["Tables"]["events"]["Row"];
type DraftRow = Database["public"]["Tables"]["division_drafts"]["Row"];

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

async function readEvent(db: Db, eventId: string): Promise<EventRow | null> {
  const { data, error } = await db.from("events").select("*").eq("id", eventId).maybeSingle();
  if (error) throw error;
  return data;
}

const isOpenRed = (e: EventRow) =>
  e.red_at !== null && e.resolved_at === null && e.emailed_at === null;

/** 時光機快轉的毫秒數（一般專題 0）：送給 AI 的時間要換成專題時間 */
async function shiftMs(db: Db, projectId: string): Promise<number> {
  const { data, error } = await db
    .from("projects")
    .select("time_shift_minutes")
    .eq("id", projectId)
    .single();
  if (error) throw error;
  return data.time_shift_minutes * MINUTE_MS;
}
const shiftIso = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

async function members(db: Db, projectId: string) {
  const { data, error } = await db
    .from("members")
    .select("id, display_name")
    .eq("project_id", projectId);
  if (error) throw error;
  return (data ?? []).map((m) => ({ id: m.id, name: m.display_name }));
}

/** 事件聊天室的訊息（專題時間）；沒有聊天室、或聊天室關閉了 AI 讀取（12/13）= [] */
async function eventChat(db: Db, eventId: string, shift: number): Promise<EventChatMessage[]> {
  const channel = await db
    .from("channels")
    .select("id, allow_ai")
    .eq("event_id", eventId)
    .maybeSingle();
  if (channel.error) throw channel.error;
  if (!channel.data?.allow_ai) return [];
  const { data, error } = await db
    .from("messages")
    .select("sender_id, content, created_at")
    .eq("channel_id", channel.data.id)
    .order("created_at")
    .limit(300);
  if (error) throw error;
  return (data ?? [])
    .filter((m) => !isAiNotice(m.content))
    .map((m) => ({
      memberId: m.sender_id,
      text: m.content,
      at: shiftIso(m.created_at, shift),
    }));
}

// ---------- #6 紅色事件的 3 個方案 ----------

/** 組 E 要的輸入：同一個 Milestone 的任務、有空程度、問題任務的近況或回報紀錄、求助內容、聊天室 */
async function proposalInput(
  db: Db,
  e: EventRow,
  extra: Pick<ProposeEventPlansInput, "instruction" | "previous">,
): Promise<ProposeEventPlansInput | null> {
  const shift = await shiftMs(db, e.project_id);
  const problem = await db.from("tasks").select("id, milestone_id").eq("id", e.task_id).single();
  if (problem.error) throw problem.error;
  const milestoneId = problem.data.milestone_id;
  const [people, active, milestone, chat] = await Promise.all([
    members(db, e.project_id),
    db
      .from("tasks")
      .select(
        "id, title, deadline, progress, milestone_id, task_assignees(member_id), division_drafts!tasks_draft_id_fkey!inner(status)",
      )
      .eq("project_id", e.project_id)
      .eq("division_drafts.status", "active"),
    milestoneId
      ? db.from("milestones").select("name, start_date, end_date").eq("id", milestoneId).single()
      : Promise.resolve(null),
    eventChat(db, e.id, shift),
  ]);
  if (active.error) throw active.error;
  if (milestone?.error) throw milestone.error;
  const all = (active.data ?? []).map((t) => ({
    taskId: t.id,
    title: t.title,
    assigneeIds: t.task_assignees.map((a) => a.member_id),
    deadline: t.deadline,
    progress: t.progress,
    milestoneId: t.milestone_id,
  }));
  const tasks = all.filter((t) => t.milestoneId === milestoneId);
  if (!tasks.some((t) => t.taskId === e.task_id)) return null; // 任務已經不在生效分工裡

  const reason = e.reason as EventReason;
  const [latest, history, help] = await Promise.all([
    db
      .from("checkins")
      .select("note")
      .eq("task_id", e.task_id)
      .not("note", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    reason === "disputed" || reason === "missed" ? reportHistory(db, e.task_id, shift) : null,
    reason === "help_unanswered"
      ? db.from("help_request_groups").select("content").eq("event_id", e.id).maybeSingle()
      : null,
  ]);
  if (latest.error) throw latest.error;
  if (help?.error) throw help.error;

  return {
    today: todayInTaipei(new Date(Date.now() + shift)),
    members: people,
    milestone: milestone?.data
      ? {
          name: milestone.data.name,
          startDate: milestone.data.start_date,
          endDate: milestone.data.end_date,
        }
      : null,
    tasks: tasks.map(({ milestoneId: _m, ...t }) => t),
    problemTaskId: e.task_id,
    reason,
    latestNote: latest.data?.note ?? null,
    helpText: help?.data?.content ?? null,
    reportHistory: history ?? undefined,
    // 誰比較有空：看整個專題生效中的任務（規則算，不讓 AI 判斷）
    availability: rankAvailability(
      people.map((p) => p.id),
      all,
    ),
    pastTasks: all
      .filter((t) => t.milestoneId !== milestoneId && t.progress >= 100)
      .map((t) => ({ title: t.title, assigneeIds: t.assigneeIds })),
    coordinationSummary: e.ai_summary,
    chat,
    ...extra,
  };
}

/** 問題任務的回報與疑問（疑問只用中立改寫版，不含原文與檢查人） */
async function reportHistory(db: Db, taskId: string, shift: number): Promise<ReportHistoryEntry[]> {
  const checkins = await db
    .from("checkins")
    .select("id, kind, progress, note, created_at")
    .eq("task_id", taskId)
    .order("created_at", { ascending: false })
    .limit(10);
  if (checkins.error) throw checkins.error;
  const rows = checkins.data ?? [];
  const reviews = rows.length
    ? await db
        .from("reviews")
        .select("neutral_question, reviewed_at")
        .in(
          "checkin_id",
          rows.map((c) => c.id),
        )
        .eq("result", "question")
        .not("neutral_question", "is", null)
    : { data: [], error: null };
  if (reviews.error) throw reviews.error;
  const entries: ReportHistoryEntry[] = [
    ...rows.map((c): ReportHistoryEntry => ({
      kind: c.kind === "recheck" ? "rereport" : "report",
      at: shiftIso(c.created_at, shift),
      progress: c.progress,
      note: c.note,
    })),
    ...(reviews.data ?? []).flatMap((r): ReportHistoryEntry[] =>
      r.neutral_question && r.reviewed_at
        ? [{ kind: "question", at: shiftIso(r.reviewed_at, shift), text: r.neutral_question }]
        : [],
    ),
  ];
  return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export type ProposalOutcome = "published" | "skipped" | "stale" | "failed";

/**
 * 提出（或 @AI 重新提出）3 個方案。
 * request：@AI 訊息的時間與內容；轉紅色時不帶。之後又有更新的 @AI 訊息 → 不寫入（交給那一則）。
 */
export async function generateEventProposals(
  db: Db,
  eventId: string,
  request?: { messageAt: string; instruction: string },
): Promise<ProposalOutcome> {
  const e = await readEvent(db, eventId);
  if (!e || !isOpenRed(e) || e.adopted_proposal_id !== null) return "skipped";
  if (!request && e.proposal_version > 0) return "skipped"; // 轉紅色只提一次；之後靠 @AI
  if (Date.now() >= Date.parse(e.red_at!) + DAY_MS) return "skipped";

  const previous = EventProposalContent.array().safeParse(e.ai_proposals);
  const input = await proposalInput(db, e, {
    instruction: request?.instruction ?? null,
    previous: request && previous.success && previous.data.length ? previous.data : null,
  });
  if (!input) return "skipped";

  let proposals;
  try {
    proposals = (await proposeEventPlans(input)).proposals;
  } catch (err) {
    console.error(`紅色事件方案產生失敗（事件 ${eventId}）`, err);
    return "failed";
  }
  if (request && (await newerAgentRequest(db, eventId, request.messageAt))) return "stale";

  const { error } = await db.rpc("publish_week3_proposals", {
    p_event_id: eventId,
    p_expected_version: e.proposal_version,
    p_proposals: proposals as unknown as Json,
  });
  if (error) {
    if (
      [
        "STALE_PROPOSAL_VERSION",
        "VOTE_ALREADY_FINALIZED",
        "EVENT_NOT_OPEN",
        "EVENT_EXPIRED",
      ].includes(error.message)
    )
      return "stale";
    throw error;
  }
  return "published";
}

/** 這則 @AI 之後，事件聊天室還有沒有更新的 @AI 訊息 */
async function newerAgentRequest(db: Db, eventId: string, messageAt: string): Promise<boolean> {
  const channel = await db.from("channels").select("id").eq("event_id", eventId).maybeSingle();
  if (channel.error) throw channel.error;
  if (!channel.data) return false;
  const { data, error } = await db
    .from("messages")
    .select("content")
    .eq("channel_id", channel.data.id)
    .gt("created_at", messageAt);
  if (error) throw error;
  return (data ?? []).some((m) => agentMention(m.content) !== null);
}

/**
 * 事件聊天室的新訊息：開頭是 @AI、紅色事件、聊天室開著 AI 讀取 → 重新提出方案（在回應送出後跑）。
 * 開始、完成、失敗都在聊天室放一則通知，全組都看得到；被更新的 @AI 取代（stale）就不放，由那一則通知。
 */
export async function handleEventMessage(
  db: Db,
  channelId: string,
  message: { content: string; createdAt: string; projectId: string; senderId: string },
): Promise<ProposalOutcome | null> {
  const instruction = agentMention(message.content);
  if (instruction === null) return null;
  const channel = await db
    .from("channels")
    .select("event_id, allow_ai")
    .eq("id", channelId)
    .maybeSingle();
  if (channel.error) throw channel.error;
  // 關閉 AI 讀取的聊天室不理會 @AI（聊天室裡也會提示）
  if (!channel.data?.event_id || !channel.data.allow_ai) return null;
  const e = await readEvent(db, channel.data.event_id);
  if (!e || !isOpenRed(e) || e.adopted_proposal_id !== null) return "skipped";
  if (Date.now() >= Date.parse(e.red_at!) + DAY_MS) return "skipped";

  const notify = async (content: string) => {
    const { error } = await db.rpc("send_week2_message", {
      p_project_id: message.projectId,
      p_channel_id: channelId,
      p_member_id: message.senderId,
      p_content: content,
    });
    // 通知放不進去（例如事件剛結束，聊天室唯讀）不影響方案
    if (error) console.error(`@AI 通知沒有送出（事件 ${e.id}）`, error.message);
  };
  await notify(AI_NOTICES.working);
  let outcome: ProposalOutcome;
  try {
    outcome = await generateEventProposals(db, e.id, { messageAt: message.createdAt, instruction });
  } catch (err) {
    console.error(`@AI 重新提方案失敗（事件 ${e.id}）`, err);
    outcome = "failed";
  }
  if (outcome === "published") await notify(AI_NOTICES.done);
  else if (outcome === "failed") await notify(AI_NOTICES.failed);
  return outcome;
}

// ---------- #7 採用的方案 → 分工草稿 ----------

export type DraftOutcome = "linked" | "skipped" | "busy" | "invalid";

/**
 * 方案過半採用、還沒有草稿 → 建草稿並綁到事件。actorId：用誰的名義拿編輯鎖（投下決定票的人；排程時用協調者）。
 * 草稿要由協調者（沒有協調者就任何人）在分工頁確認送出，送出時 C 的 trigger 會結束事件。
 */
export async function prepareAdoptedDraft(
  db: Db,
  eventId: string,
  actorId?: string | null,
): Promise<DraftOutcome> {
  const e = await readEvent(db, eventId);
  if (!e || !isOpenRed(e) || e.adopted_proposal_id === null || e.adopted_draft_id !== null)
    return "skipped";
  const proposal = EventProposalContent.array()
    .catch([])
    .parse(e.ai_proposals)
    .find((p) => p.id === e.adopted_proposal_id);
  if (!proposal) return "invalid";
  const task = await db.from("tasks").select("milestone_id").eq("id", e.task_id).single();
  if (task.error) throw task.error;
  const mid = task.data.milestone_id;
  if (!mid) return "invalid";
  const member = actorId ?? e.coordinator_id ?? e.involved_member_ids[0] ?? null;
  if (!member) return "invalid";

  const lease = await db.rpc("week2_milestone_lease", {
    p_project_id: e.project_id,
    p_milestone_id: mid,
    p_member_id: member,
    p_action: "acquire",
  });
  if (lease.error) throw lease.error;
  const held = lease.data as { state: string; lockToken?: string };
  if (held.state !== "held" || !held.lockToken) return "busy"; // 有人正在編輯分工，之後再試
  const token = held.lockToken;
  try {
    const opened = await db.rpc("open_week2_draft", {
      p_project_id: e.project_id,
      p_milestone_id: mid,
      p_member_id: member,
      p_lock_token: token,
    });
    if (opened.error) throw opened.error;
    const row = opened.data as DraftRow;
    const current = draftFromRow(row);
    const tasks = applyEventProposal(current.tasks, proposal, () => nanoid());
    const context = await week2Context(db, e.project_id, mid);
    try {
      await checkWeek2Tasks(db, row, tasks, context);
    } catch (err) {
      console.error(`採用的方案套不上目前的分工（事件 ${eventId}）`, err);
      return "invalid";
    }
    const saved = await db.rpc("update_week2_draft", {
      p_draft_id: row.id,
      p_member_id: member,
      p_lock_token: token,
      p_expected_updated_at: row.updated_at,
      p_tasks: tasks as unknown as Json,
      p_open_questions: current.openQuestions,
    });
    if (saved.error) throw saved.error;
    const linked = await db.rpc("link_week3_event_draft", {
      p_event_id: eventId,
      p_expected_version: e.proposal_version,
      p_proposal_id: proposal.id,
      p_draft_id: row.id,
    });
    if (linked.error) {
      if (
        ["STALE_PROPOSAL_VERSION", "EVENT_NOT_OPEN", "EVENT_EXPIRED"].includes(linked.error.message)
      )
        return "skipped";
      throw linked.error;
    }
    return "linked";
  } finally {
    const released = await db.rpc("week2_milestone_lease", {
      p_project_id: e.project_id,
      p_milestone_id: mid,
      p_member_id: member,
      p_action: "release",
      p_lock_token: token,
    });
    if (released.error) console.error("放開編輯鎖失敗", released.error);
  }
}

// ---------- #5 協調摘要 ----------

/** 協調結束（agreed）或有人協調過的事件轉紅色（red）：寫 events.ai_summary；已經有就不重寫 */
export async function summarizeEvent(
  db: Db,
  eventId: string,
  ending: "agreed" | "red",
): Promise<boolean> {
  const e = await readEvent(db, eventId);
  if (!e || e.ai_summary !== null || e.coordinator_id === null) return false;
  const [people, task, chat] = await Promise.all([
    members(db, e.project_id),
    db
      .from("tasks")
      .select("title, deadline, task_assignees(member_id)")
      .eq("id", e.task_id)
      .single(),
    shiftMs(db, e.project_id).then((shift) => eventChat(db, e.id, shift)),
  ]);
  if (task.error) throw task.error;
  const summary = await summarizeCoordination({
    members: people,
    task: {
      title: task.data.title,
      assigneeIds: task.data.task_assignees.map((a) => a.member_id),
      deadline: task.data.deadline,
    },
    reason: e.reason as EventReason,
    ending,
    chat,
  });
  if (!summary) return false;
  const { error } = await db
    .from("events")
    .update({ ai_summary: summary })
    .eq("id", eventId)
    .is("ai_summary", null);
  if (error) throw error;
  return true;
}
