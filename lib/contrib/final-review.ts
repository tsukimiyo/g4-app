// 期末貢獻表與互評的收尾（12/19 組上決議）。owner：D
// - 互評：專題截止日到了（貢獻表確認開始）就可以填；每位組員（含自己）0–10 分必填、評語選填；
//   只有自己看得到自己填的，別人的只出現在寄給助教的附件（peer_reviews 沒有給前端的 RLS policy）
// - 收尾：貢獻表定案＋全員交互評，或開始後 3 天到了 → 寄一封信給助教（附件＝貢獻表＋互評），通知全組
//   3 天到了貢獻表還沒定案：用最新的草稿，沒有草稿就用系統整理的清單；沒交互評的人在附件裡標示出來
// - 只寄一次：先把 closed_at 從 null 改掉（搶到的那次）才寄。排程、時光機、投票、交互評之後都會呼叫
// 只能在權限檢查之後呼叫（admin client）。
import "server-only";
import { loadMemberCounts } from "@/lib/contrib/counts";
import {
  finalReportLines,
  finalReportText,
  missedPeerReviewers,
} from "@/lib/contrib/final-report";
import { finalReportPng } from "@/lib/contrib/final-report-image";
import {
  finalReviewDeadline,
  initialList,
  itemsOf,
  loadContributionMilestones,
  reviewRow,
} from "@/lib/contrib/review";
import { notifyProject } from "@/lib/notifications/notify";
import { gmailSmtpConfig } from "@/lib/notifications/gmail-smtp";
import { emailTaFinalReport } from "@/lib/notifications/ta-contribution-email";
import type { TaContributionEmail } from "@/lib/schemas/week3-contribution-review";
import type { PeerReviewEntry, PeerReviewState } from "@/lib/schemas/week4-peer-review";
import type { createAdminClient } from "@/lib/supabase/admin";
import { todayInTaipei } from "@/lib/time";

type Db = ReturnType<typeof createAdminClient>;

const TA_EMAIL_NOTICE: Record<TaContributionEmail, string> = {
  sent: "已寄給助教。",
  failed: "寄給助教失敗，請到貢獻表頁複製助教連結自己寄。",
  no_ta: "這個專題沒有填助教信箱，請到貢獻表頁複製助教連結自己寄。",
  not_configured: "網站還沒設定寄信，請到貢獻表頁複製助教連結自己寄。",
};

/** 一次排程最多收尾幾個專題 */
const CLOSE_BATCH = 10;

export class PeerReviewError extends Error {
  constructor(public readonly code: "NOT_OPEN" | "CLOSED" | "INCOMPLETE") {
    super(code);
  }
}

// ---------- 互評 ----------

export async function loadPeerReview(
  db: Db,
  projectId: string,
  memberId: string,
): Promise<PeerReviewState> {
  const [row, members, mine, project] = await Promise.all([
    reviewRow(db, projectId),
    db
      .from("members")
      .select("id, display_name, color")
      .eq("project_id", projectId)
      .order("joined_at"),
    db
      .from("peer_reviews")
      .select("reviewee_id, score, comment")
      .eq("project_id", projectId)
      .eq("reviewer_id", memberId),
    db.from("projects").select("time_shift_minutes").eq("id", projectId).single(),
  ]);
  if (members.error) throw members.error;
  if (mine.error) throw mine.error;
  if (project.error) throw project.error;
  const shiftMs = project.data.time_shift_minutes * 60_000;
  return {
    status: !row ? "not_open" : row.closed_at ? "closed" : "open",
    deadlineAt: row
      ? new Date(finalReviewDeadline(row.opened_at) + shiftMs).toISOString()
      : null,
    myId: memberId,
    // 自己排第一
    members: [...members.data]
      .sort((a, b) => Number(b.id === memberId) - Number(a.id === memberId))
      .map((m) => ({ id: m.id, displayName: m.display_name, color: m.color })),
    mine:
      mine.data.length === 0
        ? null
        : mine.data.map((r) => ({ revieweeId: r.reviewee_id, score: r.score, comment: r.comment })),
  };
}

export async function submitPeerReview(
  db: Db,
  projectId: string,
  memberId: string,
  items: readonly PeerReviewEntry[],
): Promise<void> {
  const r = await db.rpc("submit_peer_reviews", {
    p_project_id: projectId,
    p_reviewer_id: memberId,
    p_items: items.map((i) => ({ ...i, comment: i.comment?.trim() || null })),
  });
  if (r.error) {
    if (r.error.message === "PEER_REVIEW_NOT_OPEN") throw new PeerReviewError("NOT_OPEN");
    if (r.error.message === "PEER_REVIEW_CLOSED") throw new PeerReviewError("CLOSED");
    if (r.error.message === "PEER_REVIEW_INCOMPLETE") throw new PeerReviewError("INCOMPLETE");
    throw r.error;
  }
}

// ---------- 收尾 ----------

/** 該收尾的專題收尾、寄給助教。回傳寄了幾個專題 */
export async function closeFinalReviews(db: Db, now: number, projectId?: string): Promise<number> {
  let query = db
    .from("contribution_reviews")
    .select("project_id, opened_at, confirmed")
    .is("closed_at", null)
    .order("opened_at")
    .limit(200);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  let closed = 0;
  for (const row of data) {
    if (closed >= CLOSE_BATCH) break;
    const timeout = finalReviewDeadline(row.opened_at) <= now;
    if (!timeout && (row.confirmed === null || !(await allPeerReviewed(db, row.project_id))))
      continue;
    if (await closeOne(db, row.project_id, now)) closed += 1;
  }
  return closed;
}

async function allPeerReviewed(db: Db, projectId: string): Promise<boolean> {
  const [members, peer] = await Promise.all([
    db.from("members").select("id").eq("project_id", projectId),
    db.from("peer_reviews").select("reviewer_id").eq("project_id", projectId),
  ]);
  if (members.error) throw members.error;
  if (peer.error) throw peer.error;
  const reviewers = new Set(peer.data.map((p) => p.reviewer_id));
  return members.data.length > 0 && members.data.every((m) => reviewers.has(m.id));
}

async function closeOne(db: Db, projectId: string, now: number): Promise<boolean> {
  const row = await reviewRow(db, projectId);
  if (!row || row.closed_at) return false;
  const confirmed = itemsOf(row.confirmed);
  const items = confirmed ?? itemsOf(row.draft) ?? (await initialList(db, projectId));
  const finalKind = confirmed ? "confirmed" : "timeout";
  // 搶收尾：同時有兩個請求的話，只有一個改得到（另一個什麼都不做）
  const claim = await db
    .from("contribution_reviews")
    .update({ closed_at: new Date(now).toISOString(), final: items, final_kind: finalKind })
    .eq("project_id", projectId)
    .is("closed_at", null)
    .select("project_id");
  if (claim.error) throw claim.error;
  if (claim.data.length === 0) return false;

  // 已經定案：下面寄信失敗也不能讓收尾變成錯誤
  let taEmail: TaContributionEmail = "failed";
  let missed: string[] = [];
  try {
    const [project, members, peer, milestones, counts] = await Promise.all([
      db
        .from("projects")
        .select("id, title, course, team_name, ta_emails, is_test")
        .eq("id", projectId)
        .single(),
      db.from("members").select("id, display_name").eq("project_id", projectId).order("joined_at"),
      db
        .from("peer_reviews")
        .select("reviewer_id, reviewee_id, score, comment")
        .eq("project_id", projectId),
      loadContributionMilestones(db, projectId),
      loadMemberCounts(db, projectId, now),
    ]);
    if (project.error) throw project.error;
    if (members.error) throw members.error;
    if (peer.error) throw peer.error;
    const input = {
      project: {
        course: project.data.course,
        teamName: project.data.team_name,
        title: project.data.title,
      },
      members: members.data.map((m) => ({ id: m.id, displayName: m.display_name })),
      items,
      milestones,
      counts,
      peer: peer.data.map((p) => ({
        reviewerId: p.reviewer_id,
        revieweeId: p.reviewee_id,
        score: p.score,
        comment: p.comment,
      })),
      finalKind,
      date: todayInTaipei(new Date(now)).replaceAll("-", "/"),
    } as const;
    missed = missedPeerReviewers(input).map((m) => m.displayName);
    const lines = finalReportLines(input);
    // 寄不出去（沒有助教信箱、沒有寄件設定）就不用畫圖（要下載字型）
    const canSend = project.data.ta_emails.length > 0 && gmailSmtpConfig() !== null;
    const png = canSend
      ? await finalReportPng(lines).catch((err: unknown) => {
          console.error("期末貢獻表圖片畫不出來，改寄純文字", err);
          return null;
        })
      : null;
    taEmail = await emailTaFinalReport(project.data, {
      png,
      text: finalReportText(lines),
      summary: [
        finalKind === "confirmed"
          ? "全組已同意過半確認期末貢獻表。"
          : "期限內沒有同意過半，附上期限到時最新的貢獻表草稿。",
        missed.length ? `沒在時間內完成互評：${missed.join("、")}。` : "全組都完成了互評。",
      ].join(""),
    });
  } catch (err) {
    console.error("寄期末貢獻表與互評失敗", err);
  }
  const saved = await db
    .from("contribution_reviews")
    .update({ ta_email: taEmail })
    .eq("project_id", projectId);
  if (saved.error) console.error("記錄寄信結果失敗", saved.error);

  await notifyProject(db, projectId, {
    kind: "contrib_review",
    title:
      finalKind === "confirmed" && missed.length === 0
        ? "期末貢獻表與互評都完成了"
        : "期末貢獻表與互評的期限到了",
    body:
      TA_EMAIL_NOTICE[taEmail] +
      (missed.length ? `沒在時間內完成互評：${missed.join("、")}。` : ""),
    link: `/p/${projectId}/contrib`,
    dedupeKey: `contrib_review:closed:${projectId}`,
  });
  return true;
}
