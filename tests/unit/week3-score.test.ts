// owner：E
import { describe, expect, it } from "vitest";
import type { EventProposalContent } from "@/lib/agent/schemas/event-proposals";
import {
  scoreContrib,
  scoreProposals,
  scoreSummary,
  totalsOfProposals,
  type CaseTask,
  type ContribCase,
  type ProposalCase,
  type SummaryCase,
} from "@/eval/week3-score";

const P = "problem-id";
const OTHER = "other-id";
const names = new Map([
  ["a", "品妤"],
  ["b", "宥廷"],
  ["c", "家豪"],
  ["d", "思妤"],
]);
const problemTask: CaseTask = {
  title: "使用者測試",
  owners: ["家豪"],
  deadline: "2026-12-13",
  progress: 20,
};
const otherTask: CaseTask = {
  title: "製作簡報",
  owners: ["思妤"],
  deadline: "2026-12-14",
  progress: 30,
};
const tasks = new Map([
  [P, problemTask],
  [OTHER, otherTask],
]);

const proposalCase: ProposalCase = {
  id: "case",
  note: "測試",
  today: "2026-12-12",
  milestone: { name: "期中", startDate: "2026-12-01", endDate: "2026-12-14" },
  members: ["品妤", "宥廷", "家豪", "思妤"],
  tasks: [problemTask, otherTask],
  problem: "使用者測試",
  reason: "help_unanswered",
  mustNotAssign: ["宥廷"],
  shouldAssign: ["思妤"],
};

const prop = (
  title: string,
  changes: EventProposalContent["changes"],
  summary = "說明",
): EventProposalContent => ({
  id: title,
  template: "t",
  templateLabel: "範本",
  title,
  summary,
  dropped: null,
  changes,
});
const as = (...ids: string[]) => ids.map((memberId) => ({ memberId, part: null }));

describe("scoreProposals", () => {
  const proposals = [
    prop("品妤加入", [{ taskId: P, title: null, assignees: as("c", "a"), deadline: null }]),
    prop("拆給宥廷", [
      { taskId: P, title: "排測試流程", assignees: null, deadline: "2026-12-15" },
      { taskId: null, title: "找受試者", assignees: as("b"), deadline: null },
    ]),
    prop(
      "家豪改做簡報",
      [
        { taskId: P, title: null, assignees: as("a"), deadline: null },
        { taskId: OTHER, title: null, assignees: as("d", "c"), deadline: null },
      ],
      "家豪很不負責",
    ),
  ];
  const s = scoreProposals(proposalCase, proposals, null, tasks, names, "品妤", {
    拆給宥廷: ["沒有分給其他人"],
  });

  it("改動寫成白話（含其他任務），記下加進來的人", () => {
    expect(s.proposals[0]!.changes).toEqual(["「使用者測試」負責：家豪 → 家豪、品妤"]);
    expect(s.proposals[1]!.changes).toEqual([
      "「使用者測試」改成「排測試流程」",
      "「使用者測試」截止：12/13 → 12/15",
      "新增「找受試者」負責：宥廷｜截止 未定",
    ]);
    expect(s.proposals[2]!.changes).toEqual([
      "「使用者測試」負責：家豪 → 品妤",
      "「製作簡報」負責：思妤 → 思妤、家豪",
    ]);
    expect(s.proposals[2]!.added).toEqual(["品妤", "家豪"]);
    expect(s.proposals[1]!.beyondMilestone).toBe(true);
  });

  it("找了指示說不要找的人、沒照範本、評價字眼都會被抓到", () => {
    expect(s.forbidden).toEqual([{ proposal: "拆給宥廷", name: "宥廷" }]);
    expect(s.proposals[1]!.templateProblems).toEqual(["沒有分給其他人"]);
    expect(s.proposals[2]!.judging).toEqual(["不負責"]);
    expect(s.shouldMissing).toEqual(["思妤"]);
    expect(s.usedTopAvailable).toBe(true);
  });

  it("總結：產生失敗的案例不算進比例", () => {
    const failed = scoreProposals(proposalCase, null, "只有 2 個", tasks, names, "品妤");
    expect(failed.shouldMissing).toEqual([]);
    expect(totalsOfProposals([s, failed], [proposalCase])).toEqual({
      cases: 2,
      failed: 1,
      forbidden: 1,
      offTemplate: 1,
      judging: 1,
      shouldRate: "0%",
      topRate: "100%",
      beyondMilestone: 1,
    });
  });
});

describe("scoreSummary", () => {
  const c: SummaryCase = {
    id: "s",
    note: "",
    members: [],
    task: { title: "t", owners: [], deadline: null },
    reason: "missed",
    ending: "red",
    chat: [],
    mustKeep: [["12/14", "14 日"], ["品妤"]],
    undecidedKeep: [["結論"]],
    mustDrop: ["宥廷接手"],
  };
  const text = (approach: string[], undecided: string[]) =>
    [
      "問題：報告沒寫完",
      ...(approach.length ? ["討論出的做法：", ...approach] : ["討論出的做法：沒有"]),
      ...(undecided.length ? ["還沒決定的事：", ...undecided] : ["還沒決定的事：沒有"]),
    ].join("\n");

  it("檢查重點、還沒決定的事、不該出現在做法的字", () => {
    expect(scoreSummary(c, text(["・12/14 前宥廷接手"], ["・品妤要不要幫忙"]))).toMatchObject({
      failed: false,
      missing: ["還沒決定：結論"],
      leaks: ["宥廷接手"],
      approachWrong: false,
    });
    // 被推翻、還沒同意的說法放在「還沒決定的事」不算洩漏
    expect(
      scoreSummary(c, text(["・品妤 12/14 前排版"], ["・要不要改成宥廷接手、結論誰寫"])),
    ).toMatchObject({ missing: [], leaks: [], approachWrong: false });
  });

  it("做法有無：沒說好的做法要寫「沒有」", () => {
    expect(scoreSummary(c, text([], ["・結論"])).approachWrong).toBe(true);
    expect(scoreSummary({ ...c, noApproach: true }, text([], ["・結論"])).approachWrong).toBe(
      false,
    );
    expect(scoreSummary({ ...c, noApproach: true }, text(["・品妤"], [])).approachWrong).toBe(true);
    expect(scoreSummary(c, null).failed).toBe(true);
  });
});

describe("scoreContrib", () => {
  const c: ContribCase = {
    id: "u",
    note: "",
    members: [
      { name: "品妤", reportCount: 1, reviewCount: 1, records: [] },
      { name: "宥廷", reportCount: 1, reviewCount: 1, records: [] },
      { name: "家豪", reportCount: 1, reviewCount: 1, records: [] },
    ],
    update: { current: { 品妤: "原本", 宥廷: "原本", 家豪: "原本" }, instruction: "" },
    mustKeep: { 宥廷: [["影片"]] },
    mustDrop: { 家豪: ["混"] },
    unchanged: ["品妤", "家豪"],
    supplement: ["宥廷"],
  };

  it("檢查少了人、評價比較字眼、不該改、補充標示", () => {
    const s = scoreContrib(
      c,
      new Map([
        ["品妤", "改過了，回報最多"],
        ["宥廷", "幫忙剪影片"],
      ]),
      null,
    );
    expect(s.missingMembers).toEqual(["家豪"]);
    expect(s.leaks).toEqual(["品妤：最多"]);
    expect(s.changedUnexpectedly).toEqual(["品妤"]);
    expect(s.supplementMissing).toEqual(["宥廷"]);
    expect(s.missing).toEqual([]);
  });

  it("產生失敗時只記錯誤", () => {
    const s = scoreContrib(c, null, "壞了");
    expect(s.error).toBe("壞了");
    expect(s.missingMembers).toEqual([]);
  });
});
