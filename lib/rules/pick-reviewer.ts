// 匿名檢查的分配。owner：D（W2）｜spec-changes #37；12/9 組上回饋改成「回報後馬上抽一位」
// 純函式（random 當參數傳入）。測試：tests/unit/pick-reviewer.test.ts
//
// 分配方式：有人送出回報（一般回報、重新回報都算）時，馬上從其他組員中隨機抽一位來檢查這筆回報。
// 不能檢查：回報的人自己、重新回報時第一輪的檢查人。
// 先從「不是這項任務負責人」的組員抽；沒有這樣的人（例如全組一起負責這項任務）
// 才改抽其他共同負責人（Week 3 分工：匿名檢查的備案）。兩種都抽不到就不分配。
// 12/13 組上回饋：檢查次數要盡量平均 → 只從可以抽的人裡「這個專題被分配檢查次數最少」的幾位隨機抽。

export type ReviewTarget = {
  reporterId: string; // 回報的人
  assigneeIds: readonly string[]; // 該任務目前的負責人
  excludedReviewerId: string | null; // 重新回報：第一輪的檢查人
};

/** 可以檢查這筆回報的組員：優先不是負責人的組員，沒有才用其他共同負責人 */
export function eligibleReviewers(target: ReviewTarget, memberIds: readonly string[]): string[] {
  const others = [...new Set(memberIds)].filter(
    (id) => id !== target.reporterId && id !== target.excludedReviewerId,
  );
  const outsiders = others.filter((id) => !target.assigneeIds.includes(id));
  return outsiders.length > 0 ? outsiders : others;
}

/**
 * 抽一位檢查人；沒有可抽的 = null。random() 回傳 [0, 1)
 * reviewCounts：每位組員在這個專題已經被分配檢查幾次（沒給或沒有紀錄 = 0），只從次數最少的人裡抽
 */
export function pickReviewer(
  target: ReviewTarget,
  memberIds: readonly string[],
  random: () => number = Math.random,
  reviewCounts: ReadonlyMap<string, number> = new Map(),
): string | null {
  const eligible = eligibleReviewers(target, memberIds);
  if (eligible.length === 0) return null;
  const count = (memberId: string) => reviewCounts.get(memberId) ?? 0;
  const fewest = Math.min(...eligible.map(count));
  const pool = eligible.filter((memberId) => count(memberId) === fewest);
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
}
