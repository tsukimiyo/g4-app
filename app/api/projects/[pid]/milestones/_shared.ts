// owner: C | spec-changes #29, #31
import "server-only";
import { ApiError } from "@/lib/api/http";
import { Milestone } from "@/lib/schemas/week2";
import type { Database } from "@/lib/supabase/types";

export function milestoneFromRow(row: Database["public"]["Tables"]["milestones"]["Row"]) {
  return Milestone.parse({ id: row.id, projectId: row.project_id, name: row.name,
    startDate: row.start_date, endDate: row.end_date, createdBy: row.created_by,
    createdAt: row.created_at, updatedAt: row.updated_at });
}
export function failMilestone(error: { code?: string; message: string }): never {
  switch (error.message) {
    case "MILESTONE_NOT_FOUND": throw new ApiError(404, "MILESTONE_NOT_FOUND", "找不到這個里程碑");
    case "NOT_MEMBER": throw new ApiError(403, "NOT_MEMBER", "你不是這個專題的組員");
    case "EDIT_LOCK_LOST": throw new ApiError(409, "EDIT_LOCK_LOST", "編輯權已失效，請重新進入");
    case "MILESTONE_EDITING": throw new ApiError(409, "MILESTONE_EDITING", "有人正在編輯分工，請稍後再試");
    case "MILESTONE_HAS_TASKS": throw new ApiError(409, "MILESTONE_HAS_TASKS", "這個 Milestone 已經有任務，不能刪除");
  }
  if (error.code === "23514") throw new ApiError(400, "VALIDATION_FAILED", "里程碑名稱或日期區間不正確");
  throw error;
}
