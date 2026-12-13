// owner：D（W1、W2）。imports 相關 API 共用的小工具；不改共用契約。
import "server-only";
import { failMilestone } from "@/app/api/projects/[pid]/milestones/_shared";
import { requireCreator, requireMember, requireUser } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/http";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

export type Db = ReturnType<typeof createAdminClient>;
export type ImportRow = Database["public"]["Tables"]["transcript_imports"]["Row"];

/**
 * 未登入 → 401（先擋，避免未登入的人用 404／403 試出哪些 id 存在）
 * → 查 import，找不到 → 404
 * → Week 1（沒有 milestone）：不是組員 → 403 NOT_MEMBER；不是建立者 → 403 NOT_CREATOR
 * → Week 2（Milestone 匯入，spec-changes #31 所有人都能分工）：不是組員 → 403 NOT_MEMBER；
 *   不是上傳這份逐字稿的人 → 403 NOT_IMPORTER（發言者對應與抽取由上傳的人在同一次編輯中完成）
 */
export async function loadImport(db: Db, iid: string) {
  const user = await requireUser();
  const { data, error } = await db
    .from("transcript_imports")
    .select("*")
    .eq("id", iid)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError(404, "IMPORT_NOT_FOUND", "找不到這份逐字稿");
  const row = data as ImportRow;
  if (row.milestone_id === null) {
    const { member } = await requireCreator(row.project_id, user);
    return { row, member };
  }
  const { member } = await requireMember(row.project_id, user);
  if (row.created_by !== member.id) {
    throw new ApiError(403, "NOT_IMPORTER", "只有上傳這份逐字稿的人可以繼續操作");
  }
  return { row, member };
}

/**
 * 確認登入者持有這個 Milestone 的編輯鎖（spec-changes #31）。
 * 只是提早檢查（例如呼叫 LLM 前），真正寫入草稿時 SQL 會在同一個 transaction 再檢查一次。
 */
export async function assertMilestoneLock(
  db: Db,
  {
    projectId,
    milestoneId,
    memberId,
    lockToken,
  }: {
    projectId: string;
    milestoneId: string;
    memberId: string;
    lockToken: string;
  },
) {
  const { error } = await db.rpc("assert_week2_milestone_lock", {
    p_project_id: projectId,
    p_milestone_id: milestoneId,
    p_member_id: memberId,
    p_lock_token: lockToken,
  });
  if (error) failMilestone(error);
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

/**
 * 寫入發言者對應（PUT speakers 與 W2 自動對應共用）：
 * 更新 transcript_messages.member_id → upsert speaker_aliases → 最後才把 import 改成 mapped。
 * 中途失敗時狀態不變，重做一次就好。editable = 允許從哪些狀態改成 mapped。
 */
export async function applySpeakerMappings(
  db: Db,
  {
    importId,
    projectId,
    meetingDate,
    mappings,
    editable,
  }: {
    importId: string;
    projectId: string;
    meetingDate: string;
    mappings: readonly { speakerRaw: string; memberId: string | null }[];
    editable: readonly string[];
  },
) {
  for (const { speakerRaw, memberId } of mappings) {
    const updated = await db
      .from("transcript_messages")
      .update({ member_id: memberId })
      .eq("import_id", importId)
      .eq("speaker_raw", speakerRaw);
    if (updated.error) throw updated.error;
  }

  const aliases = await db.from("speaker_aliases").upsert(
    mappings.map((m) => ({ project_id: projectId, alias: m.speakerRaw, member_id: m.memberId })),
    { onConflict: "project_id,alias" },
  );
  if (aliases.error) throw aliases.error;

  const done = await db
    .from("transcript_imports")
    .update({ meeting_date: meetingDate, status: "mapped", error: null })
    .eq("id", importId)
    .in("status", [...editable]);
  if (done.error) throw done.error;
}
