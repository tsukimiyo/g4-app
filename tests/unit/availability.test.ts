// owner：D（Week 3）
import { describe, expect, it } from "vitest";
import { rankAvailability } from "@/lib/rules/availability";

const ids = (rows: { memberId: string }[]) => rows.map((r) => r.memberId);

describe("rankAvailability", () => {
  const tasks = [
    { assigneeIds: ["a"], progress: 100 }, // a 全部完工
    { assigneeIds: ["b"], progress: 50 }, // b 剩 50
    { assigneeIds: ["c"], progress: 10 }, // c 剩 90 + 80
    { assigneeIds: ["c", "b"], progress: 20 }, // b 再剩 80 → 130
  ];
  it("沒有沒完工任務的人優先，其次剩下工作量少的人", () => {
    const rows = rankAvailability(["a", "b", "c", "d"], tasks);
    expect(ids(rows).slice(0, 2).sort()).toEqual(["a", "d"]); // d 沒有任務
    expect(ids(rows).slice(2)).toEqual(["b", "c"]);
    expect(rows.find((r) => r.memberId === "c")).toEqual({
      memberId: "c",
      openTasks: 2,
      remaining: 170,
    });
  });
  it("排除指定的人（例如當事人）", () => {
    expect(ids(rankAvailability(["a", "b", "c"], tasks, ["a"]))).toEqual(["b", "c"]);
  });
  it("一樣的話隨機排", () => {
    let n = 0;
    const seq = [0.9, 0.1];
    const rows = rankAvailability(["a", "d"], tasks, [], () => seq[n++ % 2]!);
    expect(ids(rows)).toEqual(["d", "a"]);
  });
});
