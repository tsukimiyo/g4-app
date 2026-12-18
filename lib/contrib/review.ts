// 期末貢獻表確認（12/13 組上需求；12/19 組上決議修改）。owner：D
// 1. 專題截止日（台北日期）到了 → 開「貢獻表確認」聊天室（排程與時光機會跑 openContributionReviews）。
//    12/19：不再發通知，改成個人頁「需要處理」的淺藍卡片；互評同時開始
// 2. 大家在聊天室討論；按「AI 依討論更新貢獻表」→ 第一次先用分工與貢獻紀錄建清單（不用 AI），再依新的討論修改（E 的 reviseContributions）
// 3. 每一版大家按同意或拒絕；同意過半就定案，之後不能再改（畫面只顯示人數，不顯示誰投了什麼）
// 4. 定案＋全員交互評，或 3 天到了 → 一起寄給助教（lib/contrib/final-review.ts，只寄一次）
// 規則（過半、版本、不能用舊版投票、定案後不能改）在資料庫的 RPC（migration final_review_peer）。只能在權限檢查之後呼叫。
import "server-only";
import { nanoid } from "nanoid";
import { buildContributionList } from "@/lib/agent/contribution-list";
import { reviseContributions } from "@/lib/agent/revise-contributions";
import { loadMemberCounts } from "@/lib/contrib/counts";
import { notifyProject } from "@/lib/notifications/notify";
import {
  ContributionItem,
  FinalKind,
  TaContributionEmail,
  type ContributionMilestones,
  type ContributionReview,
  type ContributionVoteChoice,
} from "@/lib/schemas/week3-contribution-review";
import { Contribution, type ContributionsResponse } from "@/lib/schemas/week3-contributions";
import type { createAdminClient } from "@/lib/supabase/admin";
import { taPath } from "@/lib/ta/link";
import { todayInTaipei } from "@/lib/time";
import { chatToTranscript } from "@/lib/transcript/chat-to-transcript";

type Db = ReturnType<typeof createAdminClient>;

/** 一次排程最多開幾個專題（避免超過 Vercel 的執行時間） */
const OPEN_BATCH = 20;
/** 給 AI 的討論最多幾則（取最新的） */
const MAX_MESSAGES = 200;
/** 貢獻表與互評要在開始後幾天內完成（12/19 組上決議） */
export const FINAL_REVIEW_DAYS = 3;
const FINAL_REVIEW_MS = FINAL_REVIEW_DAYS * 24 * 60 * 60 * 1000;

/** 期限（真實時間，epoch ms）。opened_at 會被時光機往前推，所以快轉也會到期 */
export const finalReviewDeadline = (openedAt: string) => Date.parse(openedAt) + FINAL_REVIEW_MS;

export class ContributionReviewError extends Error {
  constructor(
    public readonly code:
      | "NOT_OPEN"
      | "AI_NOT_ALLOWED"
      | "NO_NEW_MESSAGES"
      | "STALE"
      | "ALREADY_CONFIRMED"
      | "CLOSED"
      | "EMPTY"
      | "LLM_FAILED",
  ) {
    super(code);
  }
}

/**
 * GET /api/projects/[pid]/contributions 的資料（每筆貢獻紀錄＋完成回報、檢查的期數）。
 * counts：要算期數的時候給；visibleTo = 只給這位組員自己的（12/19：期末討論開始前看不到別人的），null = 全部
 */
export async function loadContributionMembers(
  db: Db,
  projectId: string,
  counts?: { now: number; visibleTo: string | null },
): Promise<ContributionsResponse["members"]> {
  const [people, periodCounts] = await Promise.all([
    db.from("members").select("id, display_name").eq("project_id", projectId).order("joined_at"),
    counts ? loadMemberCounts(db, projectId, counts.now) : null,
  ]);
  if (people.error) throw people.error;
  const members = people.data.map((m) => {
    const visible = counts && (counts.visibleTo === null || counts.visibleTo === m.id);
    const c = visible ? (periodCounts?.get(m.id) ?? null) : null;
    const zero = { done: 0, due: 0 };
    return {
      memberId: m.id,
      displayName: m.display_name,
      reportCount: c?.reports.done ?? 0,
      reviewCount: c?.reviews.done ?? 0,
      reports: visible ? (c?.reports ?? zero) : null,
      reviews: visible ? (c?.reviews ?? zero) : null,
    };
  });
  const entries: ReturnType<typeof Contribution.parse>[] = [];
  // 固定順序分頁，不要被 PostgREST 的筆數上限默默截斷
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db
      .from("contributions")
      .select("id,member_id,kind,content,task_id,event_id,created_at")
      .eq("project_id", projectId)
      .order("created_at")
      .order("id")
      .range(offset, offset + 499);
    if (error) throw error;
    for (const row of data)
      entries.push(
        Contribution.parse({
          id: row.id,
          memberId: row.member_id,
          kind: row.kind,
          content: row.content,
          taskId: row.task_id,
          eventId: row.event_id,
          createdAt: row.created_at,
        }),
      );
    if (data.length < 500) break;
  }
  return members.map((member) => ({
    ...member,
    contributions: entries.filter((entry) => entry.memberId === member.memberId),
  }));
}

// ---------- 1. 開始確認 ----------

/** 截止日已到、還沒開始確認的專題 → 開聊天室（12/19：不發通知，個人頁有卡片）。回傳開了幾個 */
export async function openContributionReviews(
  db: Db,
  now: number,
  projectId?: string,
): Promise<number> {
  let query = db
    .from("projects")
    .select("id")
    .lte("final_deadline", todayInTaipei(new Date(now)))
    .order("final_deadline", { ascending: false })
    .limit(1000);
  if (projectId) query = query.eq("id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  const ids = (data ?? []).map((p) => p.id);
  if (ids.length === 0) return 0;
  const done = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const r = await db
      .from("contribution_reviews")
      .select("project_id")
      .in("project_id", ids.slice(i, i + 100));
    if (r.error) throw r.error;
    for (const x of r.data) done.add(x.project_id);
  }
  let opened = 0;
  for (const id of ids.filter((id) => !done.has(id)).slice(0, OPEN_BATCH)) {
    const r = await db.rpc("open_week3_contribution_review", { p_project_id: id });
    if (r.error) throw r.error;
    if ((r.data as { opened: boolean }).opened) opened += 1;
  }
  return opened;
}

// ---------- 讀取 ----------

type ReviewRow = {
  project_id: string;
  channel_id: string;
  version: number;
  draft: unknown;
  drafted_until: string | null;
  drafted_by: string | null;
  drafted_at: string | null;
  confirmed: unknown;
  confirmed_version: number | null;
  confirmed_at: string | null;
  opened_at: string;
  closed_at: string | null;
  final: unknown;
  final_kind: string | null;
  ta_email: string | null;
};

/** 舊格式（每人一段）讀不成清單 → null */
export const itemsOf = (value: unknown) => ContributionItem.array().nullable().catch(null).parse(value);

export async function reviewRow(db: Db, projectId: string): Promise<ReviewRow | null> {
  const { data, error } = await db
    .from("contribution_reviews")
    .select("*")
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  // 舊格式的草稿當作還沒整理過：討論從頭讀，下次更新重建清單
  const legacyDraft = itemsOf(data.draft) === null;
  const legacyConfirmed = itemsOf(data.confirmed) === null;
  return {
    ...data,
    ...(legacyDraft && { draft: null, drafted_until: null }),
    ...(legacyConfirmed && { confirmed: null, confirmed_version: null, confirmed_at: null }),
  };
}

/** 草稿整理之後的新訊息（最新的 MAX_MESSAGES 則，照時間排） */
async function newMessages(db: Db, row: ReviewRow) {
  let query = db
    .from("messages")
    .select("sender_id, content, created_at", { count: "exact" })
    .eq("channel_id", row.channel_id)
    .order("created_at", { ascending: false })
    .limit(MAX_MESSAGES);
  if (row.drafted_until) query = query.gt("created_at", row.drafted_until);
  const { data, error, count } = await query;
  if (error) throw error;
  return { messages: (data ?? []).reverse(), count: count ?? 0 };
}

export async function loadContributionReview(
  db: Db,
  projectId: string,
  memberId: string,
): Promise<ContributionReview | null> {
  const row = await reviewRow(db, projectId);
  if (!row) return null;
  const [votes, members, channel, fresh, peer, project, milestones] = await Promise.all([
    db
      .from("contribution_review_votes")
      .select("member_id, choice")
      .eq("project_id", projectId)
      .eq("version", row.version),
    db.from("members").select("id").eq("project_id", projectId),
    db.from("channels").select("allow_ai").eq("id", row.channel_id).single(),
    newMessages(db, row),
    db.from("peer_reviews").select("reviewer_id").eq("project_id", projectId),
    db.from("projects").select("time_shift_minutes").eq("id", projectId).single(),
    loadContributionMilestones(db, projectId),
  ]);
  if (votes.error) throw votes.error;
  if (members.error) throw members.error;
  if (channel.error) throw channel.error;
  if (peer.error) throw peer.error;
  if (project.error) throw project.error;
  const ids = new Set(members.data.map((m) => m.id));
  const valid = votes.data.filter((v) => ids.has(v.member_id));
  const mine = valid.find((v) => v.member_id === memberId)?.choice ?? null;
  const reviewers = new Set(peer.data.map((p) => p.reviewer_id).filter((id) => ids.has(id)));
  const shiftMs = project.data.time_shift_minutes * 60_000;
  return {
    channelId: row.channel_id,
    openedAt: row.opened_at,
    deadlineAt: new Date(finalReviewDeadline(row.opened_at) + shiftMs).toISOString(),
    version: row.version,
    draft: itemsOf(row.draft),
    draftedAt: row.drafted_at,
    draftedBy: row.drafted_by,
    confirmed: itemsOf(row.confirmed),
    confirmedVersion: row.confirmed_version,
    confirmedAt: row.confirmed_at,
    closedAt: row.closed_at,
    final: itemsOf(row.final),
    finalKind: FinalKind.nullable().catch(null).parse(row.final_kind),
    taEmail: TaContributionEmail.nullable().catch(null).parse(row.ta_email),
    taPath: row.closed_at === null ? null : taPath(projectId),
    votes: {
      accepts: valid.filter((v) => v.choice === "accept").length,
      rejects: valid.filter((v) => v.choice === "reject").length,
      needed: Math.floor(ids.size / 2) + 1,
      mine: mine === "accept" || mine === "reject" ? mine : null,
    },
    peer: {
      submitted: reviewers.has(memberId),
      submittedCount: reviewers.size,
      memberCount: Math.max(1, ids.size),
    },
    newMessages: fresh.count,
    allowAi: channel.data.allow_ai,
    ...milestones,
  };
}

/** 貢獻表依里程碑分組用：里程碑（照開始日）與每個任務在哪個里程碑 */
export async function loadContributionMilestones(
  db: Db,
  projectId: string,
): Promise<ContributionMilestones> {
  const [milestones, tasks] = await Promise.all([
    db
      .from("milestones")
      .select("id, name")
      .eq("project_id", projectId)
      .order("start_date")
      .order("created_at"),
    db.from("tasks").select("id, milestone_id").eq("project_id", projectId).limit(5000),
  ]);
  if (milestones.error) throw milestones.error;
  if (tasks.error) throw tasks.error;
  return {
    milestones: milestones.data,
    taskMilestones: Object.fromEntries(
      tasks.data.flatMap((t) => (t.milestone_id ? [[t.id, t.milestone_id]] : [])),
    ),
  };
}

/** 助教查看頁的資料：只有已寄出（定案或 3 天到了）的貢獻表。呼叫前要先驗證連結（projectIdFromTaToken） */
export async function loadFinalContributions(db: Db, projectId: string) {
  const [row, project, members, milestones] = await Promise.all([
    reviewRow(db, projectId),
    db.from("projects").select("course, team_name, title").eq("id", projectId).maybeSingle(),
    db
      .from("members")
      .select("id, display_name, color")
      .eq("project_id", projectId)
      .order("joined_at"),
    loadContributionMilestones(db, projectId),
  ]);
  if (project.error) throw project.error;
  if (members.error) throw members.error;
  const items = itemsOf(row?.final ?? null);
  const finalKind = FinalKind.nullable().catch(null).parse(row?.final_kind ?? null);
  if (!project.data || !row?.closed_at || !items || !finalKind) return null;
  return {
    course: project.data.course,
    teamName: project.data.team_name,
    title: project.data.title,
    finalKind,
    closedAt: row.closed_at,
    items,
    milestones,
    members: members.data.map((m) => ({ id: m.id, displayName: m.display_name, color: m.color })),
  };
}

// ---------- 2. AI 依討論更新 ----------

export async function updateContributionDraft(
  db: Db,
  projectId: string,
  memberId: string,
  expectedVersion: number,
): Promise<{ changed: boolean; openQuestions: string[] }> {
  const row = await reviewRow(db, projectId);
  if (!row) throw new ContributionReviewError("NOT_OPEN");
  if (row.closed_at) throw new ContributionReviewError("CLOSED");
  if (row.confirmed !== null) throw new ContributionReviewError("ALREADY_CONFIRMED");
  if (row.version !== expectedVersion) throw new ContributionReviewError("STALE");
  const channel = await db.from("channels").select("allow_ai").eq("id", row.channel_id).single();
  if (channel.error) throw channel.error;
  if (!channel.data.allow_ai) throw new ContributionReviewError("AI_NOT_ALLOWED");
  const { messages } = await newMessages(db, row);
  const current = itemsOf(row.draft);
  if (current && messages.length === 0) throw new ContributionReviewError("NO_NEW_MESSAGES");

  const people = await db
    .from("members")
    .select("id, display_name")
    .eq("project_id", projectId)
    .order("joined_at");
  if (people.error) throw people.error;

  const base = current ?? (await initialList(db, projectId));
  let next = base;
  let openQuestions: string[] = [];
  const transcript = chatToTranscript(
    messages.map((m) => ({ senderId: m.sender_id, content: m.content, createdAt: m.created_at })),
    people.data.map((m) => ({ id: m.id, displayName: m.display_name })),
  );
  if (transcript) {
    try {
      const revised = await reviseContributions({
        current: { items: base, openQuestions: [] },
        messages: transcript.messages,
        members: people.data.map((m) => ({ id: m.id, name: m.display_name })),
        meetingDate: transcript.meetingDate,
      });
      next = revised.items;
      openQuestions = revised.openQuestions;
    } catch (err) {
      console.error("貢獻表 AI 整理失敗", err);
      throw new ContributionReviewError("LLM_FAILED");
    }
  }
  if (next.length === 0) throw new ContributionReviewError("EMPTY");
  // 討論裡沒有要改的：不出新版本，已經投的確認票不會作廢；那些訊息下次會再讀一次
  if (current && JSON.stringify(next) === JSON.stringify(current))
    return { changed: false, openQuestions };

  const saved = await db.rpc("save_week3_contribution_draft", {
    p_project_id: projectId,
    p_member_id: memberId,
    p_expected_version: expectedVersion,
    p_draft: next,
    p_until: messages.at(-1)?.created_at ?? row.drafted_until ?? new Date().toISOString(),
  });
  if (saved.error) rpcError(saved.error);
  return { changed: true, openQuestions };
}

/** 第一次的清單：生效中的分工＋系統的貢獻紀錄（3 天到了還沒有草稿也用這個寄出） */
export async function initialList(db: Db, projectId: string): Promise<ContributionItem[]> {
  const [members, tasks] = await Promise.all([
    loadContributionMembers(db, projectId),
    db
      .from("tasks")
      .select(
        "id, title, progress, task_assignees(member_id, part), division_drafts!tasks_draft_id_fkey!inner(status)",
      )
      .eq("project_id", projectId)
      .order("deadline")
      .order("id"),
  ]);
  if (tasks.error) throw tasks.error;
  return buildContributionList(
    tasks.data
      .filter((t) => t.division_drafts.status === "active")
      .map((t) => ({
        taskId: t.id,
        title: t.title,
        progress: t.progress,
        assignees: t.task_assignees.map((a) => ({ memberId: a.member_id, part: a.part })),
      })),
    members.flatMap((m) => m.contributions),
    new Map(tasks.data.map((t) => [t.id, t.title])),
    () => nanoid(),
  );
}

// ---------- 3. 同意／拒絕 ----------

/** 資料庫的錯誤代碼 → ContributionReviewError */
function rpcError(error: { message: string }): never {
  const codes: Record<string, ContributionReviewError["code"]> = {
    CONTRIB_REVIEW_NOT_OPEN: "NOT_OPEN",
    STALE_CONTRIB_VERSION: "STALE",
    CONTRIB_ALREADY_CONFIRMED: "ALREADY_CONFIRMED",
    CONTRIB_REVIEW_CLOSED: "CLOSED",
  };
  const code = codes[error.message];
  if (code) throw new ContributionReviewError(code);
  throw error;
}

/** 回傳這一票是不是讓貢獻表定案了 */
export async function voteContributionReview(
  db: Db,
  projectId: string,
  memberId: string,
  version: number,
  choice: ContributionVoteChoice,
): Promise<boolean> {
  const r = await db.rpc("vote_week3_contribution_review", {
    p_project_id: projectId,
    p_member_id: memberId,
    p_version: version,
    p_choice: choice,
  });
  if (r.error) rpcError(r.error);
  const row = r.data as { confirmed_version: number | null };
  if (row.confirmed_version !== version) return false;
  // 12/19：不寫第幾版、不在這裡寄信（等互評也完成或 3 天到了，一起寄一次）
  await notifyProject(db, projectId, {
    kind: "contrib_review",
    title: "貢獻表已確認",
    body: "全組過半同意了貢獻表，之後不能再修改。還沒交互評的組員記得在期限內完成。",
    link: `/p/${projectId}/contrib`,
    dedupeKey: `contrib_review:confirmed:${projectId}`,
  });
  return true;
}
