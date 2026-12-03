// owner：D
import { describe, expect, it } from "vitest";
import { canReview, pickReviewer, type ReviewCandidate } from "@/lib/rules/pick-reviewer";

const me = "me";
const c = (checkinId: string, extra: Partial<ReviewCandidate> = {}): ReviewCandidate => ({
  checkinId,
  memberId: "other",
  assigneeIds: ["other"],
  kind: "routine",
  excludedReviewerId: null,
  ...extra,
});

describe("canReview", () => {
  it("不能檢查自己的回報", () => {
    expect(canReview(c("a", { memberId: me, assigneeIds: [me] }), me)).toBe(false);
  });
  it("自己也是負責人的共同任務不能檢查", () => {
    expect(canReview(c("a", { assigneeIds: ["other", me] }), me)).toBe(false);
  });
  it("重新回報不能再分給第一輪的檢查人", () => {
    expect(canReview(c("a", { kind: "recheck", excludedReviewerId: me }), me)).toBe(false);
    expect(canReview(c("a", { kind: "recheck", excludedReviewerId: "x" }), me)).toBe(true);
  });
});

describe("pickReviewer", () => {
  it("沒有可檢查的 → null（等下一位送出的人）", () => {
    expect(pickReviewer([], me)).toBeNull();
    expect(pickReviewer([c("a", { memberId: me, assigneeIds: [me] })], me)).toBeNull();
  });
  it("依 random 從可檢查的回報中挑一筆", () => {
    const list = [c("a"), c("b", { memberId: me, assigneeIds: [me] }), c("c"), c("d")];
    expect(pickReviewer(list, me, () => 0)?.checkinId).toBe("a");
    expect(pickReviewer(list, me, () => 0.5)?.checkinId).toBe("c");
    expect(pickReviewer(list, me, () => 0.999)?.checkinId).toBe("d");
  });
  it("自由回報也會分配", () => {
    expect(pickReviewer([c("f", { kind: "free" })], me, () => 0)?.checkinId).toBe("f");
  });
  it("有重新回報時優先分配", () => {
    const list = [c("a"), c("r", { kind: "recheck", excludedReviewerId: "x" }), c("b")];
    expect(pickReviewer(list, me, () => 0.99)?.checkinId).toBe("r");
  });
  it("random 回傳 1 也不會超出範圍", () => {
    expect(pickReviewer([c("a"), c("b")], me, () => 1)?.checkinId).toBe("b");
  });
});
