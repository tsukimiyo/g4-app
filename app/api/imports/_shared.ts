// owner：D（W1）。imports 相關 API 共用的小工具；不改共用契約。
import "server-only";
import { requireCreator, requireUser } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/http";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

export type Db = ReturnType<typeof createAdminClient>;
export type ImportRow = Database["public"]["Tables"]["transcript_imports"]["Row"];

/**
 * 未登入 → 401（先擋，避免未登入的人用 404／403 試出哪些 id 存在）
 * → 查 import，找不到 → 404 → 不是該專題組員 → 403 NOT_MEMBER；不是建立者 → 403 NOT_CREATOR
 */
export async function loadImport(db: Db, iid: string) {
  await requireUser();
  const { data, error } = await db
    .from("transcript_imports")
    .select("*")
    .eq("id", iid)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError(404, "IMPORT_NOT_FOUND", "找不到這份逐字稿");
  const row = data as ImportRow;
  const { member } = await requireCreator(row.project_id);
  return { row, member };
}

/** 專題的組員（依加入順序，與 C 的 projectContext 相同） */
export async function projectMembers(db: Db, pid: string) {
  const { data, error } = await db
    .from("members")
    .select("id, display_name")
    .eq("project_id", pid)
    .order("joined_at")
    .order("id");
  if (error) throw error;
  return (data ?? []) as { id: string; display_name: string }[];
}
