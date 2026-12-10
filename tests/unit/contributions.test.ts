// owner：D（Week 3）
import { describe, expect, it } from "vitest";
import { completionOwners, takeovers } from "@/lib/rules/contributions";
import type { DraftTask } from "@/lib/schemas/division";

const PROBLEM = "6f1c1b2e-7d4f-4a8b-9c3d-2e1f0a9b8c7d";
const OTHER = "0b8f7c1a-2d3e-4f5a-8b6c-7d8e9f0a1b2c";
const task = (key: string, taskId: string | null, owners: string[]): DraftTask => ({
  key,
  taskId,
  title: key,
  assignees: owners.map((memberId) => ({ memberId, part: null })),
  deadline: null,
  deadlineText: null,
  evidence: [],
  confidence: null,
  reportEveryDays: null,
  reportTime: "21:00",
});

describe("takeovers", () => {
  const before = [task("流程圖", PROBLEM, ["a"]), task("簡報", OTHER, ["b"])];
  it("加成共同負責的人記接手；原本的人不算", () => {
    const after = [task("流程圖", PROBLEM, ["a", "c"]), task("簡報", OTHER, ["b"])];
    expect(takeovers(before, after, PROBLEM)).toEqual([
      { memberId: "c", taskKey: "流程圖", taskId: PROBLEM, title: "流程圖" },
    ]);
  });
  it("拆出來的新任務：接下的人記接手；原本的人留著自己那塊不算", () => {
    const after = [
      task("流程圖", PROBLEM, ["a"]),
      task("流程圖（後半）", null, ["b", "d"]),
      task("簡報", OTHER, ["b", "e"]),
    ];
    expect(takeovers(before, after, PROBLEM).map((t) => [t.memberId, t.taskKey])).toEqual([
      ["b", "流程圖（後半）"],
      ["d", "流程圖（後半）"],
    ]);
  });
  it("整個改派：新的人記接手，被改派走的人不記", () => {
    const after = [task("流程圖", PROBLEM, ["c"])];
    expect(takeovers(before, after, PROBLEM).map((t) => t.memberId)).toEqual(["c"]);
  });
});

describe("completionOwners", () => {
  it("完工時記給當時的負責人", () => {
    expect(completionOwners(["a", "c", "a"], 100)).toEqual(["a", "c"]);
    expect(completionOwners(["a"], 90)).toEqual([]);
  });
});
