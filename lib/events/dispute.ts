// 事件卡要顯示的補充資料：兩次質疑的回報與疑問、能不能寄信給助教（12/14 組上決議）。owner：D
// 只能在確認是組員之後、用 admin client 呼叫。疑問只回傳中立改寫版，永遠不回傳原文與檢查人。
import "server-only";
import { taEmailConfigured } from "@/lib/notifications/ta-email";
import type { DisputeEntry, TaEmailSetup } from "@/lib/schemas/week2-coordination";
import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

/** 事件的 source_key（disputed:<重新回報的 id>）→ 回報、疑問、重新回報、疑問；不是 disputed 就沒有 */
export async function disputeEntries(
  db: Db,
  sourceKeys: readonly string[],
): Promise<Map<string, DisputeEntry[]>> {
  const out = new Map<string, DisputeEntry[]>();
  const ids = sourceKeys.flatMap((k) => (k.startsWith("disputed:") ? [k.slice(9)] : []));
  if (ids.length === 0) return out;
  const second = await db
    .from("checkins")
    .select("id, progress, note, parent_checkin_id")
    .in("id", ids);
  if (second.error) throw second.error;
  const parentIds = second.data.flatMap((c) => c.parent_checkin_id ?? []);
  const [first, reviews] = await Promise.all([
    parentIds.length
      ? db.from("checkins").select("id, progress, note").in("id", parentIds)
      : { data: [], error: null },
    db
      .from("reviews")
      .select("checkin_id, neutral_question")
      .in("checkin_id", [...ids, ...parentIds])
      .eq("kind", "assigned")
      .eq("result", "question"),
  ]);
  if (first.error) throw first.error;
  if (reviews.error) throw reviews.error;
  const parentOf = new Map((first.data ?? []).map((c) => [c.id, c]));
  const questionsOf = (checkinId: string): DisputeEntry[] =>
    reviews.data
      .filter((r) => r.checkin_id === checkinId)
      .map((r) => ({ kind: "question", text: r.neutral_question }));
  for (const c of second.data) {
    const parent = c.parent_checkin_id ? parentOf.get(c.parent_checkin_id) : undefined;
    out.set(`disputed:${c.id}`, [
      ...(parent
        ? [
            { kind: "report" as const, progress: parent.progress, note: parent.note },
            ...questionsOf(parent.id),
          ]
        : []),
      { kind: "rereport", progress: c.progress, note: c.note },
      ...questionsOf(c.id),
    ]);
  }
  return out;
}

/** 紅色事件逾時能不能寄信給助教 */
export async function taEmailSetup(db: Db, projectId: string): Promise<TaEmailSetup> {
  if (!taEmailConfigured()) return "not_configured";
  const { data, error } = await db
    .from("projects")
    .select("ta_emails")
    .eq("id", projectId)
    .single();
  if (error) throw error;
  return data.ta_emails.length ? "ready" : "no_address";
}
