// owner：E
import { describe, expect, it } from "vitest";
import type { LlmDivisionOutput } from "@/lib/agent/schemas/extract-division";
import { toDraftTasks, type ToDraftTasksContext } from "@/lib/agent/to-draft-tasks";
import { DraftTask } from "@/lib/schemas/division";

const A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const B = "0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d";
const OUTSIDER = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";

type LlmTask = LlmDivisionOutput["tasks"][number];

function task(overrides: Partial<LlmTask> = {}): LlmTask {
  return {
    title: "整理教授 feedback",
    owners: [{ memberId: A, part: null }],
    deadline: "2026-12-04",
    deadlineText: "這週五前",
    evidence: [1],
    confidence: "high",
    ...overrides,
  };
}

function run(tasks: LlmTask[], ctx: Partial<ToDraftTasksContext> = {}) {
  let n = 0;
  return toDraftTasks(
    { tasks, unassignedMembers: [], openQuestions: [] },
    {
      memberIds: new Set([A, B]),
      messageCount: 10,
      newKey: () => `k${n++}`,
      ...ctx,
    },
  );
}

describe("toDraftTasks", () => {
  it("移除不在名單的 owner", () => {
    const [t] = run([
      task({
        owners: [
          { memberId: OUTSIDER, part: null },
          { memberId: A, part: null },
        ],
      }),
    ]);
    expect(t!.assignees).toEqual([{ memberId: A, part: null }]);
  });

  it("owner 全部不在名單 → 任務保留但變成未指派", () => {
    const [t] = run([task({ owners: [{ memberId: "冠廷", part: null }] })]);
    expect(t!.assignees).toEqual([]);
  });

  it("移除不存在的 evidence 編號；全部移除後丟掉整個任務", () => {
    const result = run([
      task({ title: "保留", evidence: [3, -1, 10, 1.5] }),
      task({ title: "丟掉", evidence: [10, 99] }),
    ]);
    expect(result.map((t) => t.title)).toEqual(["保留"]);
    expect(result[0]!.evidence).toEqual([3]);
  });

  it("evidence 為空的任務直接丟掉", () => {
    expect(run([task({ evidence: [] })])).toEqual([]);
  });

  it("evidence 去重並排序", () => {
    const [t] = run([task({ evidence: [5, 2, 5] })]);
    expect(t!.evidence).toEqual([2, 5]);
  });

  it("deadline 不是 YYYY-MM-DD → null，保留 deadlineText", () => {
    const result = run([
      task({ deadline: "下週五", deadlineText: "下週五前" }),
      task({ deadline: "2026/12/04" }),
      task({ deadline: "2026-02-30" }),
    ]);
    expect(result.map((t) => t.deadline)).toEqual([null, null, null]);
    expect(result[0]!.deadlineText).toBe("下週五前");
  });

  it("合法的 deadline 原樣保留；deadlineText 空白 → null", () => {
    const [t] = run([task({ deadline: "2026-12-10", deadlineText: "  " })]);
    expect(t!.deadline).toBe("2026-12-10");
    expect(t!.deadlineText).toBeNull();
  });

  it("補上 key（唯一）、taskId = null、reportEveryDays = null、reportTime = 21:00", () => {
    const result = run([task(), task({ title: "流程圖" })]);
    expect(new Set(result.map((t) => t.key)).size).toBe(2);
    for (const t of result) {
      expect(t.taskId).toBeNull();
      expect(t.reportEveryDays).toBeNull();
      expect(t.reportTime).toBe("21:00");
    }
  });

  it("owners → assignees（欄位名稱轉換）", () => {
    const [t] = run([
      task({
        owners: [
          { memberId: A, part: "前半" },
          { memberId: B, part: "  " },
        ],
      }),
    ]);
    expect(t).not.toHaveProperty("owners");
    expect(t!.assignees).toEqual([
      { memberId: A, part: "前半" },
      { memberId: B, part: null },
    ]);
  });

  it("同一位 owner 重複出現只留一個", () => {
    const [t] = run([
      task({
        owners: [
          { memberId: A, part: null },
          { memberId: A, part: "重複" },
        ],
      }),
    ]);
    expect(t!.assignees).toHaveLength(1);
  });

  it("標題去空白、超過 40 字截斷；空白標題丟掉", () => {
    const result = run([task({ title: `  ${"長".repeat(50)}  ` }), task({ title: "   " })]);
    expect(result).toHaveLength(1);
    expect(result[0]!.title).toBe("長".repeat(40));
  });

  it("輸出一定通過 DraftTask schema", () => {
    const result = run([
      task({ title: "x".repeat(60), owners: [{ memberId: A, part: "p".repeat(60) }] }),
      task({ deadline: "nope", confidence: "low" }),
    ]);
    for (const t of result) expect(DraftTask.safeParse(t).success).toBe(true);
  });
});
