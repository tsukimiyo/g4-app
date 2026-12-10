// 「整理成分工」時，Milestone 已經有哪些分工。owner：D（Week 3，spec-changes #44）
// 純函式。測試：tests/unit/revision-base.test.ts
//
// 已經有分工（草稿裡有手動或已生效的任務）→ 用 E 的 reviseDivision() 修改，不會重複新增；
// 沒有 → 照舊用 extractDivision() 新增（merge_week2_extract）。
//
// 草稿只記得一份 import 的依據，所以規則與 merge_week2_extract 一致：
// - 上一份匯入（還沒生效）的 AI 建議會被這次取代：不算已有分工，也不交給 AI 修改。
//   聊天室匯入從「上次送出的分工」之後讀，那些訊息這次會再讀到
// - 上一份匯入的待釐清問題也一起取代
// - 這次沒改到的任務，依據指向別份匯入，對不回來 → 清空
import type { DraftTask } from "@/lib/schemas/division";

export type DraftSnapshot = {
  tasks: readonly DraftTask[];
  openQuestions: readonly string[];
  /** 草稿目前的依據來自哪份匯入；手動草稿 = null */
  importId: string | null;
};

/** 還沒生效的 AI 建議（上一份匯入產生、沒被手動加過） */
function isPendingSuggestion(t: DraftTask): boolean {
  return t.taskId === null && t.confidence !== null;
}

/** 要交給 AI 修改的現有分工；tasks 是空的 = 沒有分工，改走新增 */
export function revisionBase(draft: DraftSnapshot): {
  tasks: DraftTask[];
  openQuestions: string[];
} {
  if (draft.importId === null)
    return { tasks: [...draft.tasks], openQuestions: [...draft.openQuestions] };
  return { tasks: draft.tasks.filter((t) => !isPendingSuggestion(t)), openQuestions: [] };
}

/** 這次沒改到的任務清空依據（草稿的 import 換成這次的，舊編號會指到錯的訊息） */
export function clearStaleEvidence(
  tasks: readonly DraftTask[],
  touchedKeys: Iterable<string>,
): DraftTask[] {
  const touched = new Set(touchedKeys);
  return tasks.map((t) => (touched.has(t.key) ? t : { ...t, evidence: [] }));
}
