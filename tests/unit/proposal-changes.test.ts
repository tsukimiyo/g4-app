import { describe, expect, it } from "vitest";
import { changedTaskIds, proposalTasks } from "@/components/events/proposal-changes";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const T1 = "33333333-3333-4333-8333-333333333333";
const T2 = "44444444-4444-4444-8444-444444444444";
const a = { memberId: A, part: null };
const b = { memberId: B, part: null };
const current = [{ id: T1, title: "流程圖", deadline: "2026-12-14", assignees: [a] }];
const change = (over: object) => ({
  taskId: T1,
  title: null,
  assignees: null,
  deadline: null,
  ...over,
});

describe("proposalTasks", () => {
  it("修改：顯示採用後的內容，只有變的欄位附上原本的值", () => {
    expect(proposalTasks({ changes: [change({ assignees: [a, b] })] }, current)).toEqual([
      {
        key: T1,
        kind: "edit",
        title: "流程圖",
        assignees: [a, b],
        deadline: "2026-12-14",
        before: { assignees: [a] },
      },
    ]);
    const all = change({ title: "主要流程", deadline: "2026-12-16" });
    expect(proposalTasks({ changes: [all] }, current)[0]?.before).toEqual({
      title: "流程圖",
      deadline: "2026-12-14",
    });
  });

  it("新增：沒有原本的值", () => {
    const add = change({ taskId: null, title: "整理結果", assignees: [b] });
    expect(proposalTasks({ changes: [add] }, current)).toEqual([
      { key: "new-0", kind: "add", title: "整理結果", assignees: [b], deadline: null, before: {} },
    ]);
  });

  it("略過已刪除的任務、沒有差別的改動、不完整的新任務", () => {
    const changes = [
      change({ taskId: T2, title: "x" }),
      change({ title: "流程圖", assignees: [a] }),
      change({ taskId: null, title: "沒有負責人" }),
    ];
    expect(proposalTasks({ changes }, current)).toEqual([]);
  });

  it("只改負責的部分也算修改", () => {
    const changes = [change({ assignees: [{ memberId: A, part: "初稿" }] })];
    expect(proposalTasks({ changes }, current)[0]?.before).toEqual({ assignees: [a] });
  });

  it("方案沒有 changes 或格式不對 → 不列", () => {
    expect(proposalTasks({}, current)).toEqual([]);
    expect(proposalTasks({ changes: "壞掉" }, current)).toEqual([]);
  });
});

it("changedTaskIds：既有任務不重複，不含新任務", () => {
  const p = { changes: [change({}), change({ taskId: null }), change({ taskId: T2 })] };
  expect(changedTaskIds([p, p, {}])).toEqual([T1, T2]);
});
