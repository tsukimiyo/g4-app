// 個人頁：資料有變動時，決定要重新讀取哪幾個部分（純函式）。測試：tests/unit/dashboard-refresh.test.ts
// 以前任何變動都整頁重讀（約 14 個請求），別人回報一次全組就一起塞車。
import type { LiveChange, LiveChanges } from "@/lib/hooks/refresh-queue";

export const DASHBOARD_PARTS = [
  "tasks",
  "notifications",
  "reviews",
  "coordination",
  "help",
] as const;
export type DashboardPart = (typeof DASHBOARD_PARTS)[number];

export type DashboardContext = {
  /** 我負責的任務 */
  myTaskIds: ReadonlySet<string>;
  /** 求助卡、需要協調卡上出現的任務 */
  helpTaskIds: ReadonlySet<string>;
  coordinationTaskIds: ReadonlySet<string>;
  /** 不知道自己的 member id 時，回報一律當成可能和我有關 */
  meId?: string;
  /** 有收到疑問：協調事件結束時疑問也會跟著結束 */
  hasQuestions: boolean;
};

function partsFor({ table, event, row }: LiveChange, ctx: DashboardContext): DashboardPart[] {
  switch (table) {
    case "tasks": {
      // 新任務、刪除任務：可能分給我
      if (event !== "UPDATE" || typeof row?.id !== "string") return ["tasks", "help"];
      const parts: DashboardPart[] = [];
      if (ctx.myTaskIds.has(row.id)) parts.push("tasks");
      if (ctx.helpTaskIds.has(row.id)) parts.push("help");
      if (ctx.coordinationTaskIds.has(row.id)) parts.push("coordination");
      return parts;
    }
    case "checkins": {
      const parts: DashboardPart[] = [];
      if (typeof row?.task_id !== "string" || ctx.myTaskIds.has(row.task_id)) parts.push("tasks");
      if (!ctx.meId || !row || row.member_id === ctx.meId) parts.push("reviews");
      return parts;
    }
    case "notifications":
      // 已讀狀態改變只影響通知本身（疑問是否處理過會用新的通知重新判斷）
      if (event === "UPDATE") return ["notifications"];
      // 檢查表前端訂閱不到，靠通知得知：分配到檢查、收到疑問
      return typeof row?.kind === "string" && !/^(review|recheck)_/.test(row.kind)
        ? ["notifications"]
        : ["notifications", "reviews"];
    case "events":
      return ctx.hasQuestions ? ["coordination", "reviews"] : ["coordination"];
    case "help_request_groups":
    case "help_requests":
      return ["help", "tasks", "coordination"]; // 有人接受 → 負責人改變
    case "milestones":
      return ["tasks", "help", "coordination"];
    default:
      return [...DASHBOARD_PARTS]; // 分工生效等：影響範圍大，全部重讀
  }
}

export function partsToRefresh(changes: LiveChanges, ctx: DashboardContext): DashboardPart[] {
  if (changes === null) return [...DASHBOARD_PARTS];
  const parts = new Set(changes.flatMap((change) => partsFor(change, ctx)));
  return DASHBOARD_PARTS.filter((p) => parts.has(p));
}
