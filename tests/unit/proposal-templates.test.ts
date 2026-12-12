// owner：E
import { describe, expect, it } from "vitest";
import { eventCardLines, eventSituation } from "@/lib/agent/event-card";
import {
  PROPOSAL_TEMPLATES,
  templateProblems,
  templatesFor,
  type TemplateCheckContext,
} from "@/lib/agent/proposal-templates";
import { buildEventProposalsUserMessage } from "@/lib/agent/prompts/event-proposals";
import type { EventProposalChange } from "@/lib/agent/schemas/event-proposals";

const P = "problem";
const OTHER = "other";
const ctx: TemplateCheckContext = {
  problemTaskId: P,
  originalOwnerIds: ["orig"],
  problemTitle: "使用者測試",
  problemDeadline: "2026-12-13",
};
const as = (...ids: string[]) => ids.map((memberId) => ({ memberId, part: null }));
const prob = (o: Partial<EventProposalChange> = {}): EventProposalChange => ({
  taskId: P,
  title: null,
  assignees: null,
  deadline: null,
  ...o,
});
const add = (
  title: string,
  ids: string[],
  deadline: string | null = null,
): EventProposalChange => ({
  taskId: null,
  title,
  assignees: as(...ids),
  deadline,
});
const check = (id: string, changes: EventProposalChange[], dropped: string | null = null) => {
  const t = Object.values(PROPOSAL_TEMPLATES)
    .flat()
    .find((x) => x.id === id)!;
  return templateProblems(t, { changes, dropped }, ctx);
};

describe("eventSituation / templatesFor", () => {
  it("原因對應到三種情境，每種情境 a、b、c 三個範本", () => {
    expect(eventSituation("help_unanswered")).toBe("help");
    expect(eventSituation("disputed")).toBe("disputed");
    expect(eventSituation("missed")).toBe("disputed");
    for (const r of ["report_missed", "check_missed", "deadline_passed"] as const)
      expect(eventSituation(r)).toBe("absent");
    for (const s of ["absent", "help", "disputed"] as const)
      expect(templatesFor(s).map((t) => t.slot)).toEqual(["a", "b", "c"]);
  });

  it("只有「整個改派、改接別的任務」可以改其他任務", () => {
    const allowed = Object.values(PROPOSAL_TEMPLATES)
      .flat()
      .filter((t) => t.allowOtherTasks)
      .map((t) => t.id);
    expect(allowed).toEqual(["help_reassign"]);
  });
});

describe("eventCardLines", () => {
  it("和個人頁的需要協調卡用一樣的原因說法；沒有的欄位不顯示", () => {
    expect(
      eventCardLines({
        taskTitle: "使用者測試",
        milestoneName: "期中原型",
        ownerNames: ["家豪"],
        reason: "help_unanswered",
        stage: "red",
        deadline: "2026-12-13",
        progress: 20,
        latestNote: null,
        helpText: "找不到受試者",
      }),
    ).toEqual([
      "紅色｜求助無人接手",
      "任務：使用者測試（期中原型）",
      "負責人：家豪｜截止 12/13｜進度 20%",
      "求助內容：找不到受試者",
    ]);
  });
});

describe("templateProblems", () => {
  it("加共同負責：要保留原本的人、加新的人、不新增任務", () => {
    expect(check("absent_co_owner", [prob({ assignees: as("orig", "x") })])).toEqual([]);
    expect(check("absent_co_owner", [prob({ assignees: as("x") })])).toEqual(["原本的人沒有保留"]);
    expect(check("help_co_owner", [prob({ deadline: "2026-12-14" })])).toEqual([
      "沒有加新的共同負責人",
    ]);
    expect(check("disputed_co_owner", [prob({ assignees: as("orig", "x", "y") })])).toEqual([
      "應該只加一位",
    ]);
  });

  it("交給一人並縮小範圍：只剩一個新的人、要寫去掉什麼", () => {
    expect(check("absent_handover", [prob({ assignees: as("x") })], "不做第二輪")).toEqual([]);
    expect(check("absent_handover", [prob({ assignees: as("orig", "x") })])).toEqual([
      "沒有整個交給另一個人",
      "沒寫縮小範圍去掉了什麼",
    ]);
  });

  it("拆成小塊分給幾個人：要新增任務、分給 2–3 位新的人", () => {
    expect(
      check("absent_split", [
        prob({ title: "找受試者", assignees: as("x") }),
        add("跑測試", ["y"]),
      ]),
    ).toEqual([]);
    expect(check("absent_split", [add("跑測試", ["x"])])).toEqual([
      "分給了 1 位新的人（應該 2–3 位）",
    ]);
  });

  it("切割工作、本人保留一部分", () => {
    expect(check("help_split", [prob({ title: "排測試流程" }), add("找受試者", ["x"])])).toEqual(
      [],
    );
    expect(check("help_split", [prob({ assignees: as("x") }), add("找受試者", ["orig"])])).toEqual([
      "問題任務沒有改成本人保留的部分",
      "求助者沒有保留一部分",
      "沒有分給其他人",
    ]);
  });

  it("整個改派、求助者改接別的任務；其他範本改了其他任務會被抓到", () => {
    const swap = [
      prob({ assignees: as("x") }),
      { taskId: OTHER, title: null, assignees: as("orig"), deadline: null },
    ];
    expect(check("help_reassign", swap)).toEqual([]);
    expect(check("help_reassign", [prob({ assignees: as("x") })])).toEqual([
      "求助者沒有改接另一個任務",
    ]);
    expect(check("help_co_owner", [prob({ assignees: as("orig", "x") }), swap[1]!])).toEqual([
      "改了其他任務",
    ]);
  });

  it("拆成小任務：每一塊都要有截止日", () => {
    expect(
      check("disputed_small_tasks", [
        prob({ title: "完成結論" }),
        add("放 demo 截圖", ["orig"], "2026-12-13"),
      ]),
    ).toEqual([]);
    expect(
      check("disputed_small_tasks", [prob({ title: "完成結論" }), add("放截圖", ["orig"])]),
    ).toEqual(["有小任務沒有截止日"]);
  });

  it("有爭議的部分改派：原本的人保留已完成的部分，剩下的交給別人", () => {
    expect(
      check("disputed_partial", [prob({ title: "前半部簡報" }), add("結論與截圖", ["x"])]),
    ).toEqual([]);
    expect(
      check("disputed_partial", [prob({ title: "前半部簡報" }), add("結論", ["orig", "x"])]),
    ).toEqual(["有爭議的部分沒有改派給別人"]);
  });
});

describe("buildEventProposalsUserMessage", () => {
  it("有空名單列出每個人手上的任務和做過的任務（判斷相關）", () => {
    const msg = buildEventProposalsUserMessage({
      today: "2026-12-12",
      members: [],
      milestone: null,
      card: {
        taskTitle: "剪輯 demo 影片",
        milestoneName: null,
        ownerNames: ["家豪"],
        reason: "report_missed",
        stage: "red",
        deadline: null,
        progress: 30,
        latestNote: null,
        helpText: null,
      },
      templates: templatesFor("absent"),
      otherTasks: [],
      availability: [
        { name: "思妤", openTasks: [], doneTasks: [{ title: "設計問卷", past: false }] },
        {
          name: "宥廷",
          openTasks: [{ title: "串接後端 API", progress: 40 }],
          doneTasks: [{ title: "剪輯宣傳影片", past: true }],
        },
      ],
      reportHistory: [],
      coordinationSummary: null,
      chatLines: [],
      instruction: null,
      previous: null,
    });
    expect(msg).toContain(
      [
        "<available_members>",
        "1. 思妤",
        "   手上：沒有未完成的任務",
        "   做過：設計問卷",
        "2. 宥廷",
        "   手上：串接後端 API（40%）",
        "   做過：剪輯宣傳影片（之前的 Milestone）",
        "</available_members>",
      ].join("\n"),
    );
  });
});
