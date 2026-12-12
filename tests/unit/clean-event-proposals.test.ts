// owner：E
import { describe, expect, it } from "vitest";
import {
  applyEventProposal,
  cleanEventProposals,
  isValidYmd,
  type CleanProposalsContext,
} from "@/lib/agent/clean-event-proposals";
import { templatesFor } from "@/lib/agent/proposal-templates";
import type { LlmEventProposals } from "@/lib/agent/schemas/event-proposals";
import type { DraftTask } from "@/lib/schemas/division";

const A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const B = "0b7e4c1d-2f3a-4b5c-9d6e-1f2a3b4c5d6e";
const C = "4c3b2a19-8f7e-4d6c-9b5a-4f3e2d1c0b9a";
const OUTSIDER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const PROBLEM = "3d2c1b0a-9f8e-4d7c-8b6a-5f4e3d2c1b0a";
const OTHER = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

type Proposal = LlmEventProposals["proposals"][number];
type Change = Proposal["changes"][number];

function ctx(situation: "absent" | "help" = "absent"): CleanProposalsContext {
  let n = 0;
  return {
    problem: { taskId: PROBLEM, title: "使用者測試", assigneeIds: [A], deadline: "2026-12-13" },
    otherTasks: [
      { key: "t1", taskId: OTHER, title: "製作簡報", assigneeIds: [B], deadline: "2026-12-14" },
    ],
    templates: templatesFor(situation),
    memberIds: new Set([A, B, C]),
    today: "2026-12-12",
    newId: () => `p${++n}`,
  };
}

const change = (o: Partial<Change> = {}): Change => ({
  target: "problem",
  title: null,
  owners: null,
  deadline: null,
  ...o,
});
const proposal = (
  template: Proposal["template"],
  title: string,
  changes: Change[],
  dropped: string | null = null,
): Proposal => ({ template, title, summary: `${title}的說明`, dropped, changes });
const owner = (memberId: string, part: string | null = null) => ({ memberId, part });

describe("isValidYmd", () => {
  it("只接受真的存在的日期", () => {
    expect(isValidYmd("2026-12-14")).toBe(true);
    expect(isValidYmd("2026-02-30")).toBe(false);
    expect(isValidYmd("12/14")).toBe(false);
  });
});

describe("cleanEventProposals", () => {
  it("依範本 a、b、c 的順序各取一個，帶上範本 id 與名稱", () => {
    const out = cleanEventProposals(
      {
        proposals: [
          proposal("c", "拆給兩人", [
            change({ owners: [owner(B)], title: "找受試者" }),
            change({ target: "new", title: "跑測試", owners: [owner(C)], deadline: "2026-12-13" }),
          ]),
          proposal("a", "C 一起負責", [change({ owners: [owner(A), owner(C)] })]),
          proposal("b", "交給 C", [change({ owners: [owner(C)] })], "不做第二輪測試"),
          proposal("a", "第二個 a", [change({ owners: [owner(A), owner(B)] })]),
        ],
      },
      ctx(),
    );
    expect(out.map((p) => [p.template, p.templateLabel, p.title])).toEqual([
      ["absent_co_owner", "加共同負責", "C 一起負責"],
      ["absent_handover", "交給一人並縮小範圍", "交給 C"],
      ["absent_split", "拆成小塊分給幾個人", "拆給兩人"],
    ]);
    expect(out[1]!.dropped).toBe("不做第二輪測試");
    expect(out[2]!.changes).toEqual([
      { taskId: PROBLEM, title: "找受試者", assignees: [owner(B)], deadline: null },
      { taskId: null, title: "跑測試", assignees: [owner(C)], deadline: "2026-12-13" },
    ]);
  });

  it("缺的範本就少一個", () => {
    const out = cleanEventProposals(
      { proposals: [proposal("a", "C 一起負責", [change({ owners: [owner(A), owner(C)] })])] },
      ctx(),
    );
    expect(out).toHaveLength(1);
  });

  it("其他任務只有範本允許時（改派、改接別的任務）才能改；key 不分大小寫", () => {
    const swap = [change({ owners: [owner(B)] }), change({ target: "T1", owners: [owner(A)] })];
    const absent = cleanEventProposals({ proposals: [proposal("b", "x", swap)] }, ctx("absent"));
    expect(absent[0]!.changes.map((c) => c.taskId)).toEqual([PROBLEM]);

    const help = cleanEventProposals({ proposals: [proposal("c", "x", swap)] }, ctx("help"));
    expect(help[0]!.changes).toEqual([
      { taskId: PROBLEM, title: null, assignees: [owner(B)], deadline: null },
      { taskId: OTHER, title: null, assignees: [owner(A)], deadline: null },
    ]);
  });

  it("不存在的 key 丟掉；同一個任務改兩次只留第一次", () => {
    const out = cleanEventProposals(
      {
        proposals: [
          proposal("a", "x", [
            change({ target: "t9", owners: [owner(C)] }),
            change({ owners: [owner(A), owner(B)] }),
            change({ owners: [owner(A), owner(C)] }),
          ]),
        ],
      },
      ctx(),
    );
    expect(out[0]!.changes).toEqual([
      { taskId: PROBLEM, title: null, assignees: [owner(A), owner(B)], deadline: null },
    ]);
  });

  it("名單外的人拿掉；全部被拿掉就當作不改負責人", () => {
    const out = cleanEventProposals(
      {
        proposals: [
          proposal("a", "加人", [
            change({ owners: [owner(A), owner(OUTSIDER), owner(B), owner(B)] }),
          ]),
          proposal("b", "只有外人", [change({ owners: [owner(OUTSIDER)] })]),
        ],
      },
      ctx(),
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.changes[0]!.assignees).toEqual([owner(A), owner(B)]);
  });

  it("早於今天或格式錯的截止日當作不改；跟目前一樣的改動丟掉", () => {
    const out = cleanEventProposals(
      {
        proposals: [
          proposal("a", "過去", [change({ deadline: "2026-12-11" })]),
          proposal("b", "壞日期", [change({ deadline: "下週一" })]),
          proposal("c", "一樣", [
            change({ owners: [owner(A)], deadline: "2026-12-13", title: "使用者測試" }),
          ]),
        ],
      },
      ctx(),
    );
    expect(out).toEqual([]);
  });

  it("新任務沒有標題或沒有負責人就丟掉", () => {
    const out = cleanEventProposals(
      {
        proposals: [
          proposal("a", "沒標題", [change({ target: "new", title: " ", owners: [owner(B)] })]),
          proposal("b", "沒人", [change({ target: "new", title: "找受試者", owners: [] })]),
        ],
      },
      ctx(),
    );
    expect(out).toEqual([]);
  });

  it("名稱、說明、去掉的部分、任務標題太長會截斷；名稱空白時用範本名稱", () => {
    const out = cleanEventProposals(
      {
        proposals: [
          {
            template: "c",
            title: " ",
            summary: "說".repeat(200),
            dropped: "刪".repeat(100),
            changes: [change({ target: "new", title: "長".repeat(60), owners: [owner(B)] })],
          },
        ],
      },
      ctx(),
    );
    expect(out[0]!.title).toBe("拆成小塊分給幾個人");
    expect([...out[0]!.summary]).toHaveLength(120);
    expect([...out[0]!.dropped!]).toHaveLength(60);
    expect([...out[0]!.changes[0]!.title!]).toHaveLength(40);
  });
});

describe("applyEventProposal", () => {
  const task = (o: Partial<DraftTask>): DraftTask => ({
    key: "k",
    taskId: null,
    title: "任務",
    assignees: [],
    deadline: null,
    deadlineText: null,
    evidence: [],
    confidence: "high",
    reportEveryDays: 2,
    reportTime: "21:00",
    ...o,
  });
  const tasks = [
    task({
      key: "k1",
      taskId: PROBLEM,
      title: "使用者測試",
      assignees: [owner(A)],
      deadline: "2026-12-13",
      deadlineText: "下週五",
    }),
    task({ key: "k2", taskId: OTHER, title: "製作簡報", assignees: [owner(B)] }),
  ];

  it("改問題任務（保留回報設定），新任務接在最後，沒提到的任務不動", () => {
    const next = applyEventProposal(
      tasks,
      {
        changes: [
          { taskId: PROBLEM, title: null, assignees: [owner(A, "跑測試")], deadline: "2026-12-14" },
          { taskId: null, title: "找受試者", assignees: [owner(C)], deadline: null },
        ],
      },
      () => "new-key",
    );
    expect(next[0]).toEqual({
      ...tasks[0],
      assignees: [owner(A, "跑測試")],
      deadline: "2026-12-14",
      deadlineText: null,
    });
    expect(next[1]).toBe(tasks[1]);
    expect(next[2]).toEqual(
      task({
        key: "new-key",
        title: "找受試者",
        assignees: [owner(C)],
        confidence: null,
        reportEveryDays: null,
      }),
    );
  });

  it("改派互換：兩個任務的負責人都改；只改負責人時保留原本的截止日與原文", () => {
    const next = applyEventProposal(
      tasks,
      {
        changes: [
          { taskId: PROBLEM, title: null, assignees: [owner(B)], deadline: null },
          { taskId: OTHER, title: null, assignees: [owner(A)], deadline: null },
        ],
      },
      () => "x",
    );
    expect(next.map((t) => t.assignees)).toEqual([[owner(B)], [owner(A)]]);
    expect(next[0]!.deadline).toBe("2026-12-13");
    expect(next[0]!.deadlineText).toBe("下週五");
  });

  it("問題任務已經不在分工裡：略過它，只加新任務", () => {
    const next = applyEventProposal(
      [tasks[1]!],
      {
        changes: [
          { taskId: PROBLEM, title: null, assignees: [owner(B)], deadline: null },
          { taskId: null, title: "找受試者", assignees: [owner(C)], deadline: null },
        ],
      },
      () => "x",
    );
    expect(next.map((t) => t.title)).toEqual(["製作簡報", "找受試者"]);
  });
});
