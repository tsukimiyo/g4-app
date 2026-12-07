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
  it("nobody eligible → null (e.g. everyone shares the task)", () => {
    expect(pickReviewer({ ...target, assigneeIds: members }, members)).toBeNull();
    expect(pickReviewer(target, ["a"])).toBeNull();
  });
});
