// owner: D | Week 2 anonymous review dispatch (spec-changes #37；12/9 組上回饋改版)
// 只能在 API 裡、權限檢查之後呼叫（用 admin client）。
//
// 每筆回報送出時 SQL 會在 checkin_review_jobs 排一筆工作（C 的 trigger）。這裡處理它：
// 從其他組員隨機抽一位（pickReviewer）來檢查「這筆回報」，建立 reviews 列，再通知他。
// 抽不到（例如只有回報者與第一輪檢查人）也標記為已處理。送出時失敗的由排程（/api/cron/tick）補做。
import "server-only";
import { notifyMembers } from "@/lib/notifications/notify";
import { pickReviewer } from "@/lib/rules/pick-reviewer";
import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

export type DispatchResult =
  | { state: "assigned"; reviewId: string; reviewerId: string }
  | { state: "no_candidate" }
  | { state: "already_processed" };

export async function processReviewJob(
  db: Db,
  checkinId: string,
  { random = Math.random }: { now?: number; random?: () => number } = {},
): Promise<DispatchResult> {
  const job = await db
    .from("checkin_review_jobs")
    .select("processed_at")
    .eq("checkin_id", checkinId)
    .maybeSingle();
  if (job.error) throw job.error;
  if (!job.data || job.data.processed_at) return { state: "already_processed" };

  const checkin = await db
    .from("checkins")
    .select("id, project_id, member_id, task_id, kind, parent_checkin_id")
    .eq("id", checkinId)
    .single();
  if (checkin.error) throw checkin.error;
  const c = checkin.data;

  const existing = await db
    .from("reviews")
    .select("id")
    .eq("checkin_id", checkinId)
    .eq("kind", "assigned")
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) {
    await markProcessed(db, checkinId);
    return { state: "already_processed" };
  }

  const [members, assignees, firstRound, past] = await Promise.all([
    db.from("members").select("id").eq("project_id", c.project_id),
    db.from("task_assignees").select("member_id").eq("task_id", c.task_id),
    c.parent_checkin_id
      ? db
          .from("reviews")
          .select("reviewer_id")
          .eq("checkin_id", c.parent_checkin_id)
          .eq("kind", "assigned")
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // 每位組員已經被分配檢查幾次：檢查次數要盡量平均（pickReviewer 只從最少的人裡抽）
    db.from("reviews").select("reviewer_id").eq("project_id", c.project_id).eq("kind", "assigned"),
  ]);
  if (members.error) throw members.error;
  if (assignees.error) throw assignees.error;
  if (firstRound.error) throw firstRound.error;
  if (past.error) throw past.error;
  const reviewCounts = new Map<string, number>();
  for (const r of past.data ?? []) {
    reviewCounts.set(r.reviewer_id, (reviewCounts.get(r.reviewer_id) ?? 0) + 1);
  }

  const reviewerId = pickReviewer(
    {
      reporterId: c.member_id,
      assigneeIds: (assignees.data ?? []).map((a) => a.member_id),
      excludedReviewerId: firstRound.data?.reviewer_id ?? null,
    },
    (members.data ?? []).map((m) => m.id),
    random,
    reviewCounts,
  );
  if (!reviewerId) {
    await markProcessed(db, checkinId);
    return { state: "no_candidate" };
  }

  const inserted = await db
    .from("reviews")
    .insert({
      project_id: c.project_id,
      checkin_id: c.id,
      checkin_member_id: c.member_id,
      reviewer_id: reviewerId,
      kind: "assigned",
      round: c.kind === "recheck" ? 2 : 1,
    })
    .select("id")
    .single();
  if (inserted.error?.code === "23505") {
    // 同時有另一個請求（例如排程補做）已經分配過
    await markProcessed(db, checkinId);
    return { state: "already_processed" };
  }
  if (inserted.error) throw inserted.error;
  await markProcessed(db, checkinId);
  await notifyMembers(db, c.project_id, [reviewerId], {
    kind: "review_assigned",
    title: "有一筆回報需要你檢查",
    body: "看一下進度和說明是否合理，選「沒問題」或「有疑問」。你的身分不會被看到。",
    link: `/p/${c.project_id}/review`,
  });
  return { state: "assigned", reviewId: inserted.data.id, reviewerId };
}

async function markProcessed(db: Db, checkinId: string) {
  const { error } = await db
    .from("checkin_review_jobs")
    .update({ processed_at: new Date().toISOString() })
    .eq("checkin_id", checkinId)
    .is("processed_at", null);
  if (error) throw error;
}

/** 排程補做：送出後因為錯誤沒處理到的工作（olderThanMs 避免和剛送出的請求搶） */
export async function processPendingReviewJobs(
  db: Db,
  {
    now = Date.now(),
    olderThanMs = 60_000,
    projectId,
  }: {
    now?: number;
    olderThanMs?: number;
    projectId?: string;
  } = {},
): Promise<number> {
  let query = db
    .from("checkin_review_jobs")
    .select("checkin_id, checkins!inner(project_id)")
    .is("processed_at", null)
    .lte("created_at", new Date(now - olderThanMs).toISOString())
    .order("created_at")
    .limit(100);
  if (projectId) query = query.eq("checkins.project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  let processed = 0;
  for (const job of data ?? []) {
    await processReviewJob(db, job.checkin_id, { now });
    processed++;
  }
  return processed;
}
