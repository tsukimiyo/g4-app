// 分工流程的入口限制：第一次分工全部由建立專題的人處理，其他組員只能進全組確認頁。
// 避免多人同時編輯同一份草稿互相蓋掉。API 端也會擋（requireCreator，403 NOT_CREATOR）。owner：B
import type { ReactNode } from "react";
import { MOCK_MODE, MOCK_PROJECT_ID } from "@/lib/mock-mode";
import { id as idSchema } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/server";
import { DivisionGuard } from "./DivisionGuard";

export default async function DivisionLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ pid: string }>;
}) {
  const { pid } = await params;

  // Mock 模式與 A 的 demo 專題（pid = "demo"）不擋，方便開發
  if (MOCK_MODE || pid === MOCK_PROJECT_ID || !idSchema.safeParse(pid).success) {
    return children;
  }

  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  // 沒登入由 proxy 導去登入頁；讀不到專題（不是組員）交給各頁自己顯示錯誤
  if (!user) return children;
  const { data: project } = await db
    .from("projects")
    .select("created_by")
    .eq("id", pid)
    .maybeSingle();
  if (!project) return children;

  let ownerName: string | null = null;
  const isOwner = project.created_by === user.id;
  if (!isOwner) {
    const { data: owner } = await db
      .from("members")
      .select("display_name")
      .eq("project_id", pid)
      .eq("user_id", project.created_by)
      .maybeSingle();
    ownerName = owner?.display_name ?? null;
  }

  return (
    <DivisionGuard pid={pid} isOwner={isOwner} ownerName={ownerName}>
      {children}
    </DivisionGuard>
  );
}
