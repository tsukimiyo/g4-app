// owner: A | Project-scoped, published tables only. Never subscribe to anonymous reviews.
import type { LiveChange } from "@/lib/hooks/refresh-queue";
import type { LiveSource } from "@/lib/hooks/use-live-refresh";

/** 這些頁面只顯示生效中的分工：有人正在編輯的草稿每次自動儲存都會變動，不用跟著重讀 */
export function affectsActiveDivision({ table, row }: LiveChange): boolean {
  return table !== "division_drafts" || (row?.status !== "draft" && row?.status !== "pending");
}

export function projectReadSources(
  pid: string,
  view: "milestone" | "dashboard" | "review" | "frequency" | "help",
): LiveSource[] {
  const filter = `project_id=eq.${pid}`;
  // 回報頁只需要知道「這項任務有沒有人求助」
  if (view === "help")
    return [
      { table: "help_request_groups", filter },
      { table: "help_requests", filter },
    ];
  const tables: LiveSource["table"][] = ["tasks", "milestones", "division_drafts"];
  if (view === "dashboard" || view === "review") tables.push("checkins", "notifications");
  if (view === "dashboard") tables.push("events", "help_request_groups", "help_requests");
  // 接受求助會在同一交易新增全組可讀的貢獻紀錄；私人求助表無法通知所有組員。
  if (view === "milestone") tables.push("contributions");
  return tables.map((table) => ({ table, filter }));
}
