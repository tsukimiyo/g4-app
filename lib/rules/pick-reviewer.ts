// 匿名檢查的分配。owner：D（W2）｜spec-changes #37；12/9 組上回饋改成「回報後馬上抽一位」
// 純函式（random 當參數傳入）。測試：tests/unit/pick-reviewer.test.ts
//
// 分配方式：有人送出回報（一般回報、重新回報都算）時，馬上從其他組員中隨機抽一位來檢查這筆回報。
// 不能檢查：回報的人自己、這項任務的負責人（共同負責）、重新回報時第一輪的檢查人。
// 抽不到（例如全組都是這項任務的負責人）就不分配。

export type ReviewTarget = {
  reporterId: string; // 回報的人
  assigneeIds: readonly string[]; // 該任務目前的負責人
  excludedReviewerId: string | null; // 重新回報：第一輪的檢查人
};

/** 可以檢查這筆回報的組員 */
export function eligibleReviewers(target: ReviewTarget, memberIds: readonly string[]): string[] {
  return [...new Set(memberIds)].filter(
    (id) =>
      id !== target.reporterId &&
      !target.assigneeIds.includes(id) &&
      id !== target.excludedReviewerId,
  );
}

/** 隨機抽一位檢查人（每位機會相同）；沒有可抽的 = null。random() 回傳 [0, 1) */
export function pickReviewer(
  target: ReviewTarget,
  memberIds: readonly string[],
  random: () => number = Math.random,
): string | null {
  const pool = eligibleReviewers(target, memberIds);
  if (pool.length === 0) return null;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
}
