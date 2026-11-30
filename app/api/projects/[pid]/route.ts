// DELETE /api/projects/[pid] — 刪除專題（只有建立專題的人可以）
// owner：D（經全組同意代寫，原屬 C 的 projects API）｜spec-changes #28
import { routeId } from "@/app/api/drafts/_shared";
import { requireCreator } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 1. requireCreator(pid)：未登入 401、不是組員 403 NOT_MEMBER、不是建立者 403 NOT_CREATOR
 * 2. 刪除 projects 那一列；組員、邀請、逐字稿、草稿、任務都會跟著刪除
 *    （外鍵是 on delete cascade；指向 members 的外鍵是 deferrable，見 20261129163751）
 * 3. 回傳 { ok: true }。無法復原，前端要先請使用者輸入專題名稱確認
 */
export const DELETE = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  await requireCreator(pid);

  const db = createAdminClient();
  const { error } = await db.from("projects").delete().eq("id", pid);
  if (error) throw error;

  return json({ ok: true });
});
