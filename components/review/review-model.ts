import type { ReceivedQuestion } from "@/lib/schemas/week2-reviews";
export function canRecheck(q: ReceivedQuestion, now = Date.now()) {
  return (
    q.source === "assigned" &&
    q.round === 1 &&
    !q.rechecked &&
    !q.closed &&
    q.recheckDueAt !== null &&
    Date.parse(q.recheckDueAt) > now
  );
}
/**
 * 被質疑頁的「我需要幫忙」要帶去哪裡：
 * - help：直接填求助
 * - recheck：任務回報過完工（100%），資料庫不接受求助 → 先重新回報實際進度，送出後接著填求助
 * - null：不能求助（已不在生效分工裡，或完工而且不能再重新回報），不顯示按鈕
 */
export function helpStep(
  task: { progress: number } | undefined,
  recheckable: boolean,
): "help" | "recheck" | null {
  if (!task) return null;
  if (task.progress < 100) return "help";
  return recheckable ? "recheck" : null;
}
