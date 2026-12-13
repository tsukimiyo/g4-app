// API 的權限檢查。每個 Route Handler 第一行就要呼叫其中一個。
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { ApiError } from "./http";

/** 必須登入；回傳 Supabase auth user */
export async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "請先登入");
  return user;
}

/** 這個請求裡 requireUser() 驗證過的使用者 */
export type VerifiedUser = Awaited<ReturnType<typeof requireUser>>;

export type CurrentMember = {
  id: string;
  project_id: string;
  user_id: string;
  display_name: string;
};

/**
 * 必須是該專題的組員；回傳 user 與 member 列。
 * 同一個請求前面已經呼叫過 requireUser() 的話，把結果傳進來，不用再問一次 Auth 伺服器。
 */
export async function requireMember(projectId: string, verified?: VerifiedUser) {
  const user = verified ?? (await requireUser());
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("members")
    .select("id, project_id, user_id, display_name")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError(403, "NOT_MEMBER", "你不是這個專題的組員");
  return { user, member: data as CurrentMember };
}

/**
 * 必須是建立專題的人（projects.created_by）。用在分工的建立與編輯、刪除專題；
 * 全組確認、回報頻率等每個人都要做的事仍用 requireMember。
 * 不是組員 → 403 NOT_MEMBER；是組員但不是建立者 → 403 NOT_CREATOR
 */
export async function requireCreator(projectId: string, verified?: VerifiedUser) {
  const { user, member } = await requireMember(projectId, verified);
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("projects")
    .select("created_by")
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError(404, "PROJECT_NOT_FOUND", "找不到這個專題");
  if ((data as { created_by: string }).created_by !== user.id) {
    throw new ApiError(403, "NOT_CREATOR", "只有建立專題的人可以進行這個操作");
  }
  return { user, member };
}
