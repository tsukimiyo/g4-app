// 聊天室「整理成分工」從哪裡開始讀。owner：D（Week 3，spec-changes #44）
import "server-only";
import type { Db } from "@/app/api/imports/_shared";

/**
 * 這個聊天室上次「送出生效」的分工讀到哪一則訊息（ISO）；從來沒送出過 = null。
 * 送出過 = 這份匯入所在的草稿曾經生效（status 是 active，或之後被新版取代的 superseded）。
 * 只按了整理成分工、草稿還沒送出的匯入不算。
 */
export async function lastSubmittedUntil(db: Db, channelId: string): Promise<string | null> {
  const imports = await db
    .from("transcript_imports")
    .select("id, messages_until")
    .eq("channel_id", channelId)
    .eq("status", "done")
    .not("messages_until", "is", null)
    .order("messages_until", { ascending: false })
    .limit(50);
  if (imports.error) throw imports.error;
  const rows = imports.data ?? [];
  if (rows.length === 0) return null;
  const drafts = await db
    .from("division_drafts")
    .select("import_id")
    .in(
      "import_id",
      rows.map((r) => r.id),
    )
    .in("status", ["active", "superseded"]);
  if (drafts.error) throw drafts.error;
  const submitted = new Set((drafts.data ?? []).map((d) => d.import_id));
  return rows.find((r) => submitted.has(r.id))?.messages_until ?? null;
}
