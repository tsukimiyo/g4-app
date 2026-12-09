// owner：D（12/9 改成回報後馬上從其他組員抽一位）
import { describe, expect, it } from "vitest";
import { eligibleReviewers, pickReviewer } from "@/lib/rules/pick-reviewer";

const members = ["a", "b", "c", "d"];
const target = { reporterId: "a", assigneeIds: ["a"], excludedReviewerId: null };

describe("eligibleReviewers", () => {
  it("anyone except the reporter can be picked", () => {
    expect(eligibleReviewers(target, members)).toEqual(["b", "c", "d"]);
  });
  it("co-assignees of the task cannot review it", () => {
    expect(eligibleReviewers({ ...target, assigneeIds: ["a", "c"] }, members)).toEqual(["b", "d"]);
  });
  it("a re-report never goes back to the first-round reviewer", () => {
    expect(eligibleReviewers({ ...target, excludedReviewerId: "b" }, members)).toEqual(["c", "d"]);
  });
  it("falls back to other co-assignees when everyone else shares the task", () => {
    expect(eligibleReviewers({ ...target, assigneeIds: members }, members)).toEqual([
      "b",
      "c",
      "d",
    ]);
    expect(eligibleReviewers({ ...target, assigneeIds: ["a", "b", "c"] }, members)).toEqual(["d"]);
  });
  it("the fallback still skips the first-round reviewer", () => {
    const shared = { reporterId: "a", assigneeIds: members, excludedReviewerId: "b" };
    expect(eligibleReviewers(shared, members)).toEqual(["c", "d"]);
  });
  it("ignores duplicate member ids", () => {
    expect(eligibleReviewers(target, ["a", "b", "b"])).toEqual(["b"]);
  });
});

describe("pickReviewer", () => {
  it("gives every eligible member a chance", () => {
    expect(pickReviewer(target, members, () => 0)).toBe("b");
    expect(pickReviewer(target, members, () => 0.5)).toBe("c");
    expect(pickReviewer(target, members, () => 0.9999)).toBe("d");
  });
  it("nobody eligible → null", () => {
    expect(pickReviewer(target, ["a"])).toBeNull();
    expect(
      pickReviewer({ ...target, assigneeIds: ["a", "b"], excludedReviewerId: "b" }, ["a", "b"]),
    ).toBeNull();
  });
});
