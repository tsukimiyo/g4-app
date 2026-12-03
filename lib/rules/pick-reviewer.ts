// 匿名檢查的分配。owner：D（W2）｜spec-changes #37
// 純函式（random 當參數傳入）。測試：tests/unit/pick-reviewer.test.ts
//
// 分配方式：有人送出回報（例行、自由、重新回報都算）時，從「還沒有檢查人」的回報中，
// 挑一筆給這位送出的人檢查。沒有可挑的就等下一位送出的人。
// 不能檢查：自己的回報、自己也是負責人的任務（共同負責）、重新回報時第一輪的檢查人。
// 重新回報有 2 天期限，優先分配；其他的隨機挑。

export type ReviewCandidate = {
  checkinId: string;
  memberId: string; // 回報的人
  assigneeIds: readonly string[]; // 該任務目前的負責人
  kind: "routine" | "free" | "recheck";
  excludedReviewerId: string | null; // 重新回報：第一輪的檢查人
};

export function canReview(candidate: ReviewCandidate, reviewerId: string): boolean {
  return (
    candidate.memberId !== reviewerId &&
    !candidate.assigneeIds.includes(reviewerId) &&
    candidate.excludedReviewerId !== reviewerId
  );
}

/** 幫 reviewerId 挑一筆要檢查的回報；沒有可檢查的 = null。random() 回傳 [0, 1) */
export function pickReviewer(
  candidates: readonly ReviewCandidate[],
  reviewerId: string,
  random: () => number = Math.random,
): ReviewCandidate | null {
  const eligible = candidates.filter((c) => canReview(c, reviewerId));
  if (eligible.length === 0) return null;
  const rechecks = eligible.filter((c) => c.kind === "recheck");
  const pool = rechecks.length > 0 ? rechecks : eligible;
  const index = Math.min(pool.length - 1, Math.floor(random() * pool.length));
  return pool[index];
}
