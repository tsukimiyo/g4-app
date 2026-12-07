// owner: D | Week 2 in-app notifications (spec-changes #34)
// 只能在 API 裡、權限檢查之後呼叫（用 admin client 寫入）。
import "server-only";
import type { NotificationKind } from "@/lib/schemas/week2-notifications";
import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

export type NotificationContent = {
  kind: NotificationKind;
  title: string;
  body?: string | null;
  link?: string | null;
  /** 同一位收件人、同一個 key 只會收到一次（排程提醒重跑時用） */
  dedupeKey?: string | null;
};

/** 發給指定組員。回傳實際新增的筆數（dedupeKey 重複的會略過） */
export async function notifyMembers(
  db: Db,
  projectId: string,
  memberIds: readonly string[],
  content: NotificationContent,
): Promise<number> {
  const recipients = [...new Set(memberIds)];
  if (recipients.length === 0) return 0;
  const rows = recipients.map((memberId) => ({
    project_id: projectId,
    member_id: memberId,
    kind: content.kind,
    title: content.title.slice(0, 100),
    body: content.body ? content.body.slice(0, 500) : null,
    link: content.link ?? null,
    dedupe_key: content.dedupeKey ?? null,
  }));
  const { data, error } = content.dedupeKey
    ? await db
        .from("notifications")
        .upsert(rows, { onConflict: "member_id,dedupe_key", ignoreDuplicates: true })
        .select("id")
    : await db.from("notifications").insert(rows).select("id");
  if (error) throw error;
  return data?.length ?? 0;
}

/**
 * 發給全組，但每個人的內文可以不同（例如「你有 2 項新任務」）。
 * 內文相同的人合併成一次寫入。回傳新增筆數。
 */
export async function notifyProjectEach(
  db: Db,
  projectId: string,
  content: Omit<NotificationContent, "body"> & { excludeMemberId?: string | null },
  bodyFor: (memberId: string) => string | null,
): Promise<number> {
  const { data, error } = await db.from("members").select("id").eq("project_id", projectId);
  if (error) throw error;
  const groups = new Map<string | null, string[]>();
  for (const { id: memberId } of data ?? []) {
    if (memberId === content.excludeMemberId) continue;
    const body = bodyFor(memberId);
    groups.set(body, [...(groups.get(body) ?? []), memberId]);
  }
  let sent = 0;
  for (const [body, ids] of groups)
    sent += await notifyMembers(db, projectId, ids, { ...content, body });
  return sent;
}

/** 發給全組（可排除某位，例如觸發通知的本人） */
export async function notifyProject(
  db: Db,
  projectId: string,
  content: NotificationContent & { excludeMemberId?: string | null },
): Promise<number> {
  const { data, error } = await db.from("members").select("id").eq("project_id", projectId);
  if (error) throw error;
  const ids = (data ?? []).map((m) => m.id).filter((m) => m !== content.excludeMemberId);
  return notifyMembers(db, projectId, ids, content);
}

/**
 * 主要動作已經完成（例如分工已生效、回報已儲存）之後的附帶工作（發通知、分配檢查）：
 * 失敗只記錄，不讓 API 回錯誤，避免前端以為主要動作失敗而重送。
 */
export async function bestEffort(task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch (err) {
    console.error("附帶工作失敗（主要動作已完成）", err);
  }
}
