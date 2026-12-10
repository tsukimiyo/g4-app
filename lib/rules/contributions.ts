// 什麼時候記一筆貢獻。owner：D（Week 3，spec-changes #44、#45）
// 純函式。測試：tests/unit/contributions.test.ts
//
// 貢獻只記「做了什麼」（12/9 決策 #10），四種：
// - owner（負責）：任務完工時，記給當時的負責人（改派後接手的人也是這樣記）
// - help（幫忙）：接受別人的求助時
// - takeover（接手）：紅色方案通過、分工送出後，新加進出問題那項任務（或從它拆出的新任務）的人
// - coordination（協調）：按「我來協調」時；當事人自己協調不記（event-rules 的 recordsCoordination）
// 求助、被質疑、被改派走都不記。
import type { DraftTask } from "@/lib/schemas/division";

export type ContributionKind = "owner" | "help" | "takeover" | "coordination";

export type Takeover = { memberId: string; taskKey: string; taskId: string | null; title: string };

/**
 * 方案通過後的分工（after）比原本（before）多了哪些負責人 → 每人每項任務一筆「接手」。
 * 只看出問題的那項任務，以及這次新增的任務（拆出來的小任務）；原本就負責那項任務的人不算接手。
 */
export function takeovers(
  before: readonly DraftTask[],
  after: readonly DraftTask[],
  problemTaskId: string,
): Takeover[] {
  const original = before.find((t) => t.taskId === problemTaskId);
  const originalOwners = new Set(original?.assignees.map((a) => a.memberId) ?? []);
  const out: Takeover[] = [];
  for (const t of after) {
    if (t.taskId !== null && t.taskId !== problemTaskId) continue;
    for (const memberId of new Set(t.assignees.map((a) => a.memberId))) {
      if (originalOwners.has(memberId)) continue;
      out.push({ memberId, taskKey: t.key, taskId: t.taskId, title: t.title });
    }
  }
  return out;
}

/** 任務完工時記「負責」給誰：完工當下的負責人（每人一筆） */
export function completionOwners(assigneeIds: readonly string[], progress: number): string[] {
  return progress >= 100 ? [...new Set(assigneeIds)] : [];
}
