// 期末貢獻表確認（12/13 組上需求）。owner：D
// 1. 專題截止日（台北日期）到了 → 開「貢獻表確認」聊天室、通知全組（排程與時光機會跑 openContributionReviews）
// 2. 大家在聊天室討論；按「AI 依討論更新貢獻表」→ 第一次先依系統的貢獻紀錄整理，再依新的討論修改（E 的 summarizeContributions）
// 3. 每一版都要過半確認才成為正式的貢獻表；再更新就是新的一版，要重新確認
// 規則（過半、版本、不能用舊版確認）在資料庫的 RPC（migration week3_demo_fixes 第 9 段）。只能在權限檢查之後呼叫。
import "server-only";
import { summarizeContributions } from "@/lib/agent/contribution-summary";
import { notifyProject } from "@/lib/notifications/notify";
import { discussionInstruction, mergeParagraphs } from "@/lib/rules/contribution-review";
import {
  ContributionParagraph,
  type ContributionReview,
} from "@/lib/schemas/week3-contribution-review";
import {
  Contribution,
  ContributionCounts,
  type ContributionsResponse,
} from "@/lib/schemas/week3-contributions";
import type { createAdminClient } from "@/lib/supabase/admin";
import { todayInTaipei } from "@/lib/time";

type Db = ReturnType<typeof createAdminClient>;

/** 一次排程最多開幾個專題（避免超過 Vercel 的執行時間） */
const OPEN_BATCH = 20;
/** 給 AI 的討論最多幾則（取最新的） */
const MAX_MESSAGES = 200;

export class ContributionReviewError extends Error {
  constructor(
    public readonly code:
      | "NOT_OPEN"
      | "AI_NOT_ALLOWED"
      | "NO_NEW_MESSAGES"
      | "STALE"
      | "ALREADY_CONFIRMED"
      | "EMPTY"
      | "LLM_FAILED",
  ) {
    super(code);
  }
}

/** GET /api/projects/[pid]/contributions 的資料（回報、檢查次數＋每筆貢獻紀錄） */
export async function loadContributionMembers(
  db: Db,
  projectId: string,
): Promise<ContributionsResponse["members"]> {
  const counts = await db.rpc("week3_contribution_counts", { p_project_id: projectId });
  if (counts.error) throw counts.error;
  const members = ContributionCounts.array().parse(counts.data);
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

/** 截止日已到、還沒開始確認的專題 → 開聊天室、通知全組。回傳開了幾個 */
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
  for (const p of ids
    .filter((id) => !done.has(id))
    .slice(0, OPEN_BATCH)
    .map((id) => ({ id }))) {
    const r = await db.rpc("open_week3_contribution_review", { p_project_id: p.id });
    if (r.error) throw r.error;
    const result = r.data as { opened: boolean; channelId: string };
    if (!result.opened) continue;
    opened += 1;
    await notifyProject(db, p.id, {
      kind: "contrib_review",
      title: "專題截止日到了：一起確認貢獻表",
      body: "已開「貢獻表確認」聊天室。大家討論後請 AI 整理成貢獻表，過半確認就算數。",
      link: `/p/${p.id}/chat/${result.channelId}`,
      dedupeKey: `contrib_review:open:${p.id}`,
    });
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
};

const paragraphs = (value: unknown) =>
  value === null ? null : ContributionParagraph.array().parse(value);

async function reviewRow(db: Db, projectId: string): Promise<ReviewRow | null> {
  const { data, error } = await db
    .from("contribution_reviews")
    .select("*")
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) throw error;
  return data;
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
  const [votes, members, channel, fresh] = await Promise.all([
    db
      .from("contribution_review_votes")
      .select("member_id")
      .eq("project_id", projectId)
      .eq("version", row.version),
    db.from("members").select("id").eq("project_id", projectId),
    db.from("channels").select("allow_ai").eq("id", row.channel_id).single(),
    newMessages(db, row),
  ]);
  if (votes.error) throw votes.error;
  if (members.error) throw members.error;
  if (channel.error) throw channel.error;
  const ids = new Set(members.data.map((m) => m.id));
  const voters = votes.data.map((v) => v.member_id).filter((id) => ids.has(id));
  return {
    channelId: row.channel_id,
    openedAt: row.opened_at,
    version: row.version,
    draft: paragraphs(row.draft),
    draftedAt: row.drafted_at,
    draftedBy: row.drafted_by,
    confirmed: paragraphs(row.confirmed),
    confirmedVersion: row.confirmed_version,
    confirmedAt: row.confirmed_at,
    votes: {
      memberIds: voters,
      needed: Math.floor(ids.size / 2) + 1,
      mine: voters.includes(memberId),
    },
    newMessages: fresh.count,
    allowAi: channel.data.allow_ai,
  };
}

// ---------- 2. AI 依討論更新 ----------

export async function updateContributionDraft(
  db: Db,
  projectId: string,
  memberId: string,
  expectedVersion: number,
): Promise<void> {
  const row = await reviewRow(db, projectId);
  if (!row) throw new ContributionReviewError("NOT_OPEN");
  if (row.version !== expectedVersion) throw new ContributionReviewError("STALE");
  const channel = await db.from("channels").select("allow_ai").eq("id", row.channel_id).single();
  if (channel.error) throw channel.error;
  if (!channel.data.allow_ai) throw new ContributionReviewError("AI_NOT_ALLOWED");
  const { messages } = await newMessages(db, row);
  const current = paragraphs(row.draft);
  if (current && messages.length === 0) throw new ContributionReviewError("NO_NEW_MESSAGES");

  const [members, tasks] = await Promise.all([
    loadContributionMembers(db, projectId),
    db.from("tasks").select("id, title").eq("project_id", projectId),
  ]);
  if (tasks.error) throw tasks.error;
  const taskTitles = new Map(tasks.data.map((t) => [t.id, t.title]));
  const memberIds = members.map((m) => m.memberId);
  const nameOf = new Map(members.map((m) => [m.memberId, m.displayName]));

  const llm = async (update?: { current: ContributionParagraph[]; instruction: string }) => {
    try {
      return (await summarizeContributions({ members, taskTitles, update })).summaries;
    } catch (err) {
      console.error("貢獻表 AI 整理失敗", err);
      throw new ContributionReviewError("LLM_FAILED");
    }
  };
  // 第一次：先依系統的貢獻紀錄整理
  const base = current ?? mergeParagraphs(memberIds, [], await llm());
  let next = base;
  if (messages.length > 0) {
    const instruction = discussionInstruction(
      messages.map((m) => ({ name: nameOf.get(m.sender_id) ?? "組員", content: m.content })),
    );
    next = mergeParagraphs(memberIds, base, await llm({ current: base, instruction }));
  }
  if (next.length === 0) throw new ContributionReviewError("EMPTY");

  const saved = await db.rpc("save_week3_contribution_draft", {
    p_project_id: projectId,
    p_member_id: memberId,
    p_expected_version: expectedVersion,
    p_draft: next,
    p_until: messages.at(-1)?.created_at ?? row.drafted_until ?? new Date().toISOString(),
  });
  if (saved.error) {
    if (saved.error.message === "STALE_CONTRIB_VERSION") throw new ContributionReviewError("STALE");
    throw saved.error;
  }
}

// ---------- 3. 確認 ----------

export async function confirmContributionReview(
  db: Db,
  projectId: string,
  memberId: string,
  version: number,
): Promise<void> {
  const r = await db.rpc("confirm_week3_contribution_review", {
    p_project_id: projectId,
    p_member_id: memberId,
    p_version: version,
  });
  if (r.error) {
    if (r.error.message === "CONTRIB_REVIEW_NOT_OPEN")
      throw new ContributionReviewError("NOT_OPEN");
    if (r.error.message === "STALE_CONTRIB_VERSION") throw new ContributionReviewError("STALE");
    if (r.error.message === "CONTRIB_ALREADY_CONFIRMED")
      throw new ContributionReviewError("ALREADY_CONFIRMED");
    throw r.error;
  }
  const row = r.data as { confirmed_version: number | null; channel_id: string };
  if (row.confirmed_version === version) {
    await notifyProject(db, projectId, {
      kind: "contrib_review",
      title: "貢獻表已確認",
      body: `全組過半確認了第 ${version} 版的貢獻表。`,
      link: `/p/${projectId}/contrib`,
      dedupeKey: `contrib_review:confirmed:${projectId}:${version}`,
    });
  }
}
