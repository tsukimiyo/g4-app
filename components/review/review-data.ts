// owner: A | Only public checkin fields and D's anonymous review contract.
import { z } from "zod";
import { getJson, postJson } from "@/lib/api-client";
import {
  ReviewInbox,
  ReviewResultInput,
  ReviewResult,
  AskQuestionInput,
  AskQuestionResult,
} from "@/lib/schemas/week2-reviews";
import { createClient } from "@/lib/supabase/client";
import { loadMilestones } from "@/components/milestone/milestone-data";
export const loadReviewInbox = async (pid: string) =>
  ReviewInbox.parse(await getJson(`/api/projects/${encodeURIComponent(pid)}/reviews`));
export async function decideReview(rid: string, question?: string) {
  return ReviewResult.parse(
    await postJson(
      `/api/reviews/${encodeURIComponent(rid)}`,
      ReviewResultInput.parse(
        question === undefined ? { result: "ok" } : { result: "question", question },
      ),
    ),
  );
}
export async function askQuestion(cid: string, question: string) {
  return AskQuestionResult.parse(
    await postJson(
      `/api/checkins/${encodeURIComponent(cid)}/questions`,
      AskQuestionInput.parse({ question }),
    ),
  );
}
export async function loadReviewContext(pid: string) {
  const db = createClient();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error || !user) throw new Error("請先登入。");
  const [data, membership] = await Promise.all([
    loadMilestones(pid),
    db.from("members").select("id").eq("project_id", pid).eq("user_id", user.id).single(),
  ]);
  const me = data.members.find((m) => m.id === membership.data?.id);
  if (membership.error || !me) throw new Error("無法確認組員身分。");
  return { data, me, userId: user.id };
}
const PublicCheckin = z.object({
  id: z.string(),
  task_id: z.string(),
  member_id: z.string(),
  progress: z.number(),
  note: z.string().nullable(),
  created_at: z.string(),
});
export async function loadPublicCheckin(pid: string, key: string, byId = false) {
  const db = createClient();
  const query = db
    .from("checkins")
    .select("id, task_id, member_id, progress, note, created_at")
    .eq("project_id", pid);
  const { data, error } = await (byId ? query.eq("id", key) : query.eq("task_id", key))
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("無法讀取回報。");
  return data ? PublicCheckin.parse(data) : null;
}
