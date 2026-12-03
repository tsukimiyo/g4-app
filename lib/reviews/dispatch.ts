// owner: D | Week 2 anonymous review dispatch (spec-changes #37)
// 只能在 API 裡、權限檢查之後呼叫（用 admin client）。
//
// 每筆回報送出時 SQL 會在 checkin_review_jobs 排一筆工作（C 的 trigger）。這裡處理它：
// 幫「送出這筆回報的人」從還沒有檢查人的回報中挑一筆（pickReviewer），建立 reviews 列，
// 再通知他。沒有可挑的也標記為已處理（他自己的回報會等下一位送出的人來檢查）。
import "server-only";
import { notifyMembers } from "@/lib/notifications/notify";
import { pickReviewer, type ReviewCandidate } from "@/lib/rules/pick-reviewer";
import type { createAdminClient } from "@/lib/supabase/admin";
import { z } from "zod";

type Db = ReturnType<typeof createAdminClient>;

/** 只分配最近這段時間內的回報，避免很久以前的回報突然跑出來要人檢查 */
const CANDIDATE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 3;

/** week2_review_candidates() 的回傳（SQL 端組好的 JSON，先驗證再用） */
const Candidates = z.array(
  z.object({
    checkinId: z.uuid(),
    memberId: z.uuid(),
    assigneeIds: z.array(z.uuid()),
    kind: z.enum(["routine", "free", "recheck"]),
    excludedReviewerId: z.uuid().nullable(),
  }),
) satisfies z.ZodType<ReviewCandidate[]>;

export type DispatchResult =
  | { state: "assigned"; reviewId: string }
  | { state: "no_candidate" }
  | { state: "already_processed" };

export async function processReviewJob(
  db: Db,
  checkinId: string,
  { now = Date.now(), random = Math.random }: { now?: number; random?: () => number } = {},
): Promise<DispatchResult> {
  const job = await db
    .from("checkin_review_jobs")
    .select("processed_at")
    .eq("checkin_id", checkinId)
    .maybeSingle();
  if (job.error) throw job.error;
  if (!job.data || job.data.processed_at) return { state: "already_processed" };

  const trigger = await db
    .from("checkins")
    .select("id, project_id, member_id")
    .eq("id", checkinId)
    .single();
  if (trigger.error) throw trigger.error;
  const { project_id: projectId, member_id: reviewerId } = trigger.data;

  const existing = await db
    .from("reviews")
    .select("id")
    .eq("trigger_checkin_id", checkinId)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) {
    await markProcessed(db, checkinId);
    return { state: "already_processed" };
  }

  const loaded = await db.rpc("week2_review_candidates", {
    p_project_id: projectId,
    p_since: new Date(now - CANDIDATE_WINDOW_MS).toISOString(),
  });
  if (loaded.error) throw loaded.error;
  let candidates: ReviewCandidate[] = Candidates.parse(loaded.data ?? []);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const picked = pickReviewer(candidates, reviewerId, random);
    if (!picked) break;
    const round = picked.kind === "recheck" ? 2 : 1;
    const inserted = await db
      .from("reviews")
      .insert({
        project_id: projectId,
        checkin_id: picked.checkinId,
        checkin_member_id: picked.memberId,
        reviewer_id: reviewerId,
        kind: "assigned",
        round,
        trigger_checkin_id: checkinId,
      })
      .select("id")
      .single();
    if (inserted.error?.code === "23505") {
      // 同時有另一個請求：這筆回報剛被分給別人（換一筆），或這次送出已經分配過（結束）
      const again = await db
        .from("reviews")
        .select("id")
        .eq("trigger_checkin_id", checkinId)
        .maybeSingle();
      if (again.error) throw again.error;
      if (again.data) {
        await markProcessed(db, checkinId);
        return { state: "already_processed" };
      }
      candidates = candidates.filter((c) => c.checkinId !== picked.checkinId);
      continue;
    }
    if (inserted.error) throw inserted.error;
    await markProcessed(db, checkinId);
    await notifyMembers(db, projectId, [reviewerId], {
      kind: "review_assigned",
      title: "有一筆回報需要你檢查",
      body: "看一下進度和說明是否合理，選「沒問題」或「有疑問」。你的身分不會被看到。",
      link: `/p/${projectId}/review`,
    });
    return { state: "assigned", reviewId: inserted.data.id };
  }

  await markProcessed(db, checkinId);
  return { state: "no_candidate" };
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
