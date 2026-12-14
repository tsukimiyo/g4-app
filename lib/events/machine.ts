// owner: D | Week 3 需要協調事件的排程（spec-changes #44、#45）。只能在權限檢查之後、用 admin client 呼叫。
// /api/cron/tick、時光機共用 runEventPass；回報等寫入之後與讀取「需要協調」時只跑 syncEvents（時機見 lib/events/sync.ts）。
//
// 每次執行依序：
// 1. 求助 24 小時沒人接受 → C 的 expire_week3_help（它自己開「求助沒人接」事件）
// 2. 需要協調寫進 events：比對現在該有的事件（lib/rules/event-sync.ts）→ 新增／自動結束
// 3. 橘色 24 小時沒結束 → 轉紅色（red_at = 開始 + 24 小時）、開事件聊天室（C 的 week3_event_channel）、通知全組
// 5. 紅色還沒有方案 → AI 提出 3 個方案（lib/events/agent.ts；有人協調過的先寫協調摘要，方案會參考）
// 6. 方案過半採用、還沒有草稿（當時有人正在編輯分工）→ 再試一次建草稿
// 4. 紅色 24 小時沒結束 → 寄信給助教（C 的 notifyWeek3Ta；12/13 起測試專題也真的寄）、通知全組
// 每一步都用條件式更新或 C 的 RPC 內的鎖，重跑或同時跑都只會做一次。
import "server-only";
import { generateEventProposals, prepareAdoptedDraft, summarizeEvent } from "@/lib/events/agent";
import { notifyProject } from "@/lib/notifications/notify";
import { notifyWeek3Ta } from "@/lib/notifications/ta-email";
import { deadlineEndsAt, loadPassData, type PassData } from "@/lib/reviews/reminders";
import { EVENT_WINDOW_MS } from "@/lib/rules/event-rules";
import { planEventSync, type EventCandidate, type ExistingEvent } from "@/lib/rules/event-sync";
import type { EventPassResult } from "@/lib/schemas/week2-reminders";
import type { createAdminClient } from "@/lib/supabase/admin";
import { todayInTaipei } from "@/lib/time";

type Db = ReturnType<typeof createAdminClient>;

/** 一次排程最多寄幾封（Vercel 函式有時間上限） */
const EMAIL_BATCH = 5;
/** 一次排程最多幫幾個紅色事件呼叫 AI 提方案（每次要幾秒到幾十秒） */
const PROPOSAL_BATCH = 2;
/** 寄信結果：這些代表完成，不用再試 */
const EMAIL_DONE = new Set(["sent", "already_sent"]);

export async function runEventPass(
  db: Db,
  {
    now = Date.now(),
    projectId,
    deferAi = false,
    data,
  }: {
    now?: number;
    projectId?: string;
    /** 時光機：AI 方案與方案轉草稿（每個要幾秒到幾十秒）不在這裡跑，改由呼叫端在回應後跑 runEventAiPass */
    deferAi?: boolean;
    /** 和提醒排程共用的查詢結果（同一次排程才可以共用） */
    data?: PassData;
  } = {},
): Promise<EventPassResult> {
  const helpExpired = await expireHelp(db, now, projectId);
  const { created, autoResolved } = await syncEvents(db, now, projectId, data);
  const turnedRed = await turnRed(db, now, projectId);
  const emailed = await emailTa(db, now, projectId);
  const { proposals, drafts } = deferAi
    ? { proposals: 0, drafts: 0 }
    : await runEventAiPass(db, { now, projectId });
  return { helpExpired, created, autoResolved, turnedRed, proposals, drafts, emailed };
}

/** 事件排程裡要呼叫 AI 的步驟：紅色事件提方案、採用的方案轉分工草稿（重試） */
export async function runEventAiPass(
  db: Db,
  { now = Date.now(), projectId }: { now?: number; projectId?: string } = {},
): Promise<{ proposals: number; drafts: number }> {
  const proposals = await proposeForRed(db, now, projectId);
  const drafts = await retryAdoptedDrafts(db, projectId);
  return { proposals, drafts };
}

// ---------- 1. 求助逾時 ----------

async function expireHelp(db: Db, now: number, projectId?: string): Promise<number> {
  let query = db
    .from("help_request_groups")
    .select("id")
    .eq("status", "pending")
    .lte("asked_at", new Date(now - EVENT_WINDOW_MS).toISOString())
    .limit(50);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  let expired = 0;
  for (const g of data ?? []) {
    const r = await db.rpc("expire_week3_help", { p_group_id: g.id });
    if (r.error) throw r.error;
    if ((r.data as { status?: string } | null)?.status === "coordinated") expired += 1;
  }
  return expired;
}

// ---------- 2. 需要協調寫進 events ----------

/** 現在該有的需要協調事件（求助沒人接除外） */
export async function findEventCandidates(
  db: Db,
  now: number,
  projectId?: string,
  data: PassData = loadPassData(db, now, projectId),
): Promise<EventCandidate[]> {
  const [missed, passed, reviewed] = await Promise.all([
    data.missed,
    data.passed,
    reviewCandidates(db, now, projectId),
  ]);
  return [
    ...missed.map((m): EventCandidate => ({
      projectId: m.projectId,
      taskId: m.taskId,
      reason: m.deadlineCheck ? "check_missed" : "report_missed",
      sourceKey: `report_missed:${m.taskId}:${m.lastCheckinId ?? "none"}`,
      startedAt: m.startsAt,
      involvedMemberIds: m.assigneeIds,
    })),
    ...passed.map((p): EventCandidate => ({
      projectId: p.projectId,
      taskId: p.taskId,
      reason: "deadline_passed",
      sourceKey: `deadline_passed:${p.taskId}`,
      startedAt: deadlineEndsAt(p.deadline),
      involvedMemberIds: p.assigneeIds,
    })),
    ...reviewed,
  ];
}

/**
 * 從檢查紀錄來的事件（只回傳任務與負責人，不含檢查人）：
 * - disputed：第二輪檢查仍有疑問（從提出疑問的時間起算）
 * - missed：第一輪有疑問、過了重新回報期限還沒重新回報（從期限起算）
 * 完工的任務也算：Milestone 結束之前沒有例外（12/14 組上決議）。
 */
async function reviewCandidates(
  db: Db,
  now: number,
  projectId?: string,
): Promise<EventCandidate[]> {
  let query = db
    .from("reviews")
    .select(
      "checkin_id, project_id, round, reviewed_at, recheck_due_at, checkins!reviews_checkin_fkey(task_id)",
    )
    .eq("kind", "assigned")
    .eq("result", "question");
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []).filter((r) => r.checkins);
  if (rows.length === 0) return [];

  const round1 = rows.filter((r) => r.round === 1).map((r) => r.checkin_id);
  const rechecked = new Set<string>();
  for (let i = 0; i < round1.length; i += 100) {
    const r = await db
      .from("checkins")
      .select("parent_checkin_id")
      .in("parent_checkin_id", round1.slice(i, i + 100));
    if (r.error) throw r.error;
    for (const c of r.data ?? []) if (c.parent_checkin_id) rechecked.add(c.parent_checkin_id);
  }
  const tasks = await activeTasks(db, [...new Set(rows.map((r) => r.checkins!.task_id))], now);

  const out: EventCandidate[] = [];
  for (const r of rows) {
    const task = tasks.get(r.checkins!.task_id);
    if (!task) continue;
    let reason: "disputed" | "missed";
    let start: string | null;
    if (r.round === 2) {
      reason = "disputed";
      start = r.reviewed_at;
    } else {
      if (!r.recheck_due_at || Date.parse(r.recheck_due_at) > now) continue;
      if (rechecked.has(r.checkin_id)) continue;
      reason = "missed";
      start = r.recheck_due_at;
    }
    if (!start) continue;
    out.push({
      projectId: r.project_id,
      taskId: task.id,
      reason,
      sourceKey: `${reason}:${r.checkin_id}`,
      startedAt: Date.parse(start),
      involvedMemberIds: task.assigneeIds,
    });
  }
  return out;
}

/** 生效中的任務與負責人；已完工的只到 Milestone 結束為止 */
async function activeTasks(db: Db, ids: readonly string[], now: number) {
  const today = todayInTaipei(new Date(now));
  const out = new Map<string, { id: string; assigneeIds: string[] }>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db
      .from("tasks")
      .select(
        "id, progress, task_assignees(member_id), division_drafts!tasks_draft_id_fkey!inner(status), milestones!tasks_milestone_project_fkey(end_date)",
      )
      .in("id", ids.slice(i, i + 100))
      .eq("division_drafts.status", "active");
    if (error) throw error;
    for (const t of data ?? []) {
      if (t.progress >= 100 && (!t.milestones || today > t.milestones.end_date)) continue;
      out.set(t.id, { id: t.id, assigneeIds: t.task_assignees.map((a) => a.member_id) });
    }
  }
  return out;
}

export async function syncEvents(
  db: Db,
  now: number,
  projectId?: string,
  data?: PassData,
): Promise<{ created: number; autoResolved: number }> {
  const candidates = await findEventCandidates(db, now, projectId, data);
  const existing = await existingEvents(db, candidates, projectId);
  const plan = planEventSync(candidates, existing, now);

  let autoResolved = 0;
  for (const eid of plan.resolve) {
    // 條件式更新：同時有人按了「我來協調」或已經結束就不動
    const r = await db
      .from("events")
      .update({ resolved_at: new Date(now).toISOString() })
      .eq("id", eid)
      .is("resolved_at", null)
      .is("emailed_at", null)
      .is("coordinator_id", null)
      .is("adopted_proposal_id", null)
      .select("id");
    if (r.error) throw r.error;
    autoResolved += (r.data ?? []).length;
  }

  let created = 0;
  if (plan.insert.length > 0) {
    const r = await db
      .from("events")
      .upsert(
        plan.insert.map((c) => ({
          project_id: c.projectId,
          task_id: c.taskId,
          type: "coordination",
          reason: c.reason,
          source_key: c.sourceKey,
          involved_member_ids: c.involvedMemberIds,
          started_at: new Date(c.startedAt).toISOString(),
        })),
        { onConflict: "project_id,source_key", ignoreDuplicates: true },
      )
      .select("id");
    if (r.error) throw r.error;
    created = (r.data ?? []).length;
  }
  return { created, autoResolved };
}

/** 比對用：進行中的事件（全部），以及這些任務結束過的事件（避免重開） */
async function existingEvents(
  db: Db,
  candidates: readonly EventCandidate[],
  projectId?: string,
): Promise<ExistingEvent[]> {
  const columns =
    "id, project_id, task_id, source_key, reason, resolved_at, emailed_at, coordinator_id, adopted_proposal_id";
  type Row = {
    id: string;
    project_id: string;
    task_id: string;
    source_key: string;
    reason: string;
    resolved_at: string | null;
    emailed_at: string | null;
    coordinator_id: string | null;
    adopted_proposal_id: string | null;
  };
  const rows = new Map<string, Row>();
  let open = db.from("events").select(columns).is("resolved_at", null).is("emailed_at", null);
  if (projectId) open = open.eq("project_id", projectId);
  const openRows = await open;
  if (openRows.error) throw openRows.error;
  for (const r of (openRows.data ?? []) as Row[]) rows.set(r.id, r);
  const taskIds = [...new Set(candidates.map((c) => c.taskId))];
  for (let i = 0; i < taskIds.length; i += 100) {
    const r = await db
      .from("events")
      .select(columns)
      .in("task_id", taskIds.slice(i, i + 100));
    if (r.error) throw r.error;
    for (const e of (r.data ?? []) as Row[]) rows.set(e.id, e);
  }
  return [...rows.values()].map((r) => ({
    id: r.id,
    projectId: r.project_id,
    taskId: r.task_id,
    sourceKey: r.source_key,
    reason: r.reason,
    terminal: r.resolved_at !== null || r.emailed_at !== null,
    coordinatorId: r.coordinator_id,
    adoptedProposalId: r.adopted_proposal_id,
  }));
}

// ---------- 3. 橘色 → 紅色 ----------

async function turnRed(db: Db, now: number, projectId?: string): Promise<number> {
  let query = db
    .from("events")
    .select("id, project_id, started_at, tasks!events_task_fkey(title)")
    .is("red_at", null)
    .is("resolved_at", null)
    .is("emailed_at", null)
    .lte("started_at", new Date(now - EVENT_WINDOW_MS).toISOString())
    .limit(50);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  let turned = 0;
  for (const e of data ?? []) {
    const redAt = new Date(Date.parse(e.started_at) + EVENT_WINDOW_MS).toISOString();
    const r = await db
      .from("events")
      // 橘色的協調結束投票到此為止；紅色要結束得重新發起（票記在另一版，migration week3_demo_fixes）
      .update({ red_at: redAt, end_vote_started_at: null, end_vote_started_by: null })
      .eq("id", e.id)
      .is("red_at", null)
      .is("resolved_at", null)
      .is("emailed_at", null)
      .select("id");
    if (r.error) throw r.error;
    if ((r.data ?? []).length === 0) continue; // 同時已經轉紅或結束
    turned += 1;
    const channel = await db.rpc("week3_event_channel", { p_event_id: e.id });
    if (channel.error) throw channel.error;
    const title = e.tasks?.title ?? "任務";
    await notifyProject(db, e.project_id, {
      kind: "event_red",
      title: `需要協調：「${title}」轉紅色了`,
      body: "24 小時內沒有協調完成，已經開了事件聊天室，接下來由 AI 提出方案、全組投票。再 24 小時沒解決會通知助教。",
      link: `/p/${e.project_id}/events/${e.id}`,
      dedupeKey: `event_red:${e.id}`,
    });
  }
  return turned;
}

// ---------- 4. 紅色事件的 AI 方案 ----------

async function proposeForRed(db: Db, now: number, projectId?: string): Promise<number> {
  let query = db
    .from("events")
    .select("id, coordinator_id")
    .not("red_at", "is", null)
    .is("resolved_at", null)
    .is("emailed_at", null)
    .eq("proposal_version", 0)
    .gt("red_at", new Date(now - EVENT_WINDOW_MS).toISOString())
    .order("red_at")
    .limit(PROPOSAL_BATCH);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  let published = 0;
  for (const e of data ?? []) {
    // 有人協調過：先整理協調過程（失敗或 demo 快取模式回 null，不影響方案）
    if (e.coordinator_id) await summarizeEvent(db, e.id, "red").catch((err) => console.error(err));
    if ((await generateEventProposals(db, e.id)) === "published") published += 1;
  }
  return published;
}

// ---------- 5. 採用的方案 → 分工草稿（重試） ----------

async function retryAdoptedDrafts(db: Db, projectId?: string): Promise<number> {
  let query = db
    .from("events")
    .select("id")
    .not("adopted_proposal_id", "is", null)
    .is("adopted_draft_id", null)
    .is("resolved_at", null)
    .is("emailed_at", null)
    .limit(5);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  let linked = 0;
  for (const e of data ?? []) if ((await prepareAdoptedDraft(db, e.id)) === "linked") linked += 1;
  return linked;
}

// ---------- 6. 紅色 → 寄信給助教 ----------

async function emailTa(db: Db, now: number, projectId?: string): Promise<number> {
  let query = db
    .from("events")
    .select("id, project_id, tasks!events_task_fkey(title)")
    .not("red_at", "is", null)
    .is("resolved_at", null)
    .is("emailed_at", null)
    .lte("red_at", new Date(now - EVENT_WINDOW_MS).toISOString())
    .order("red_at")
    .limit(EMAIL_BATCH);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  let emailed = 0;
  for (const e of data ?? []) {
    const outcome = await notifyWeek3Ta(db, e.id).catch((err: unknown) => {
      console.error(`助教寄信處理失敗（事件 ${e.id}）`, err);
      return "failed";
    });
    if (!EMAIL_DONE.has(outcome)) {
      // failed／busy／retry_later／lease_lost：之後的排程再試；not_configured／manual_review：要人處理
      if (outcome === "not_configured" || outcome === "manual_review")
        console.error(`寄信給助教需要人工處理（事件 ${e.id}）：${outcome}`);
      continue;
    }
    if (outcome === "already_sent") continue;
    emailed += 1;
  }
  return emailed;
}
