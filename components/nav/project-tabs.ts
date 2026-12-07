// 專題內底部導覽列要在哪些頁面出現、哪一項是目前頁面。owner：B
export type ProjectTab = "personal" | "milestones" | "chat" | "other";

const TABS = new Map<string, ProjectTab>([
  ["personal", "personal"],
  ["milestones", "milestones"],
  ["chat", "chat"],
  ["other", "other"],
  ["contrib", "other"], // 貢獻表從「其他」進去
]);

/**
 * 分頁的第一層顯示導覽列；往下一層（聊天室、分工、回報…）下方有自己的按鈕，不顯示。
 * 例外：Milestone 詳細頁也顯示（12/9 組上回饋），它的「新增任務」那排固定在導覽列上方。
 * 回傳 null = 不顯示
 */
export function projectTab(pathname: string): ProjectTab | null {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "p") return null;
  if (parts.length === 4 && parts[2] === "milestones" && parts[3] !== "new") return "milestones";
  if (parts.length !== 3) return null;
  return TABS.get(parts[2]!) ?? null;
}
