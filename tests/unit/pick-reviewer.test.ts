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
  it("only picks among the members with the fewest past reviews", () => {
    const counts = new Map([
      ["b", 2],
      ["c", 1],
      ["d", 1],
    ]);
    expect(pickReviewer(target, members, () => 0, counts)).toBe("c");
    expect(pickReviewer(target, members, () => 0.9999, counts)).toBe("d");
    // 沒有紀錄的人算 0 次
    expect(pickReviewer(target, members, () => 0.9999, new Map([["d", 3]]))).toBe("c");
  });
  it("balancing never overrides who is eligible", () => {
    // b 一次都沒檢查過，但他是第一輪檢查人，不能抽
    const recheck = { ...target, excludedReviewerId: "b" };
    expect(
      pickReviewer(
        recheck,
        members,
        () => 0,
        new Map([
          ["c", 5],
          ["d", 5],
        ]),
      ),
    ).toBe("c");
  });
});
