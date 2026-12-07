// owner：E
import { describe, expect, it } from "vitest";
import type { DraftTask } from "@/lib/schemas/division";
import { scoreRevise, totalsOfRevise, type ReviseCase } from "../../eval/revise-score";

const A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const B = "0b7e4c1d-2f3a-4b5c-9d6e-1f2a3b4c5d6e";
const nameById = new Map([
  [A, "品妤"],
  [B, "柏翰"],
]);

const baseCase: ReviseCase = {
  id: "t",
  transcript: "x.txt",
  members: ["品妤", "柏翰"],
  finalDeadline: "2026-12-20",
  current: {
    tasks: [
      {
        title: "修改流程圖",
        keywords: ["流程圖"],
        owners: ["柏翰"],
        deadline: "2026-12-07",
        deadlineText: null,
      },
      {
        title: "錄 demo 影片",
        keywords: ["影片"],
        owners: [],
        deadline: null,
        deadlineText: null,
        expect: { owners: ["品妤"], deadline: "2026-12-18" },
      },
    ],
    openQuestions: [],
  },
  added: [{ title: "寫訪談摘要", keywords: ["訪談"], owners: ["柏翰"], deadline: "2026-12-07" }],
  optional: [{ title: "做海報", keywords: ["海報"] }],
};
const keys = ["k1", "k2"];

const task = (o: Partial<DraftTask>): DraftTask => ({
  key: "x",
  taskId: null,
  title: "x",
  assignees: [],
  deadline: null,
  deadlineText: null,
  evidence: [],
  confidence: "high",
  reportEveryDays: null,
  reportTime: "21:00",
  ...o,
});

const unchangedFlow = task({
  key: "k1",
  title: "修改流程圖",
  assignees: [{ memberId: B, part: null }],
  deadline: "2026-12-07",
});
const videoDone = task({
  key: "k2",
  title: "錄 demo 影片",
  assignees: [{ memberId: A, part: null }],
  deadline: "2026-12-18",
});
const interview = task({
  key: "n1",
  title: "寫訪談摘要",
  assignees: [{ memberId: B, part: null }],
  deadline: "2026-12-07",
});

describe("scoreRevise", () => {
  it("全部正確：不該改的沒改、該改的改對、新增抓到", () => {
    const s = scoreRevise(baseCase, keys, [unchangedFlow, videoDone, interview], nameById);
    expect(s.existing.map((e) => e.correct)).toEqual([true, true]);
    expect(s.added[0]!.correct).toBe(true);
    expect(s.duplicates).toEqual([]);
    expect(s.wrongOwnerFills).toBe(0);
    expect(s.unexpectedChanges).toBe(0);
    expect(totalsOfRevise([s])).toMatchObject({ changeAccuracy: "100%", addedAccuracy: "100%" });
  });

  it("重試後把原本的任務又新增一次 → 重複追加", () => {
    const dup = task({ key: "n2", title: "改流程圖", assignees: [{ memberId: B, part: null }] });
    const s = scoreRevise(baseCase, keys, [unchangedFlow, videoDone, interview, dup], nameById);
    expect(s.duplicates).toEqual([{ title: "改流程圖", sameAs: "修改流程圖" }]);
    expect(s.extra).toEqual([]);
  });

  it("不該改的任務換了負責人 → 不該改卻改了", () => {
    const changed = { ...unchangedFlow, assignees: [{ memberId: A, part: null }] };
    const s = scoreRevise(baseCase, keys, [changed, videoDone, interview], nameById);
    expect(s.unexpectedChanges).toBe(1);
  });

  it("只改標題不算錯，但記錄下來", () => {
    const renamed = { ...unchangedFlow, title: "更新流程圖" };
    const s = scoreRevise(baseCase, keys, [renamed, videoDone, interview], nameById);
    expect(s.unexpectedChanges).toBe(0);
    expect(totalsOfRevise([s]).titleChanges).toBe(1);
  });

  it("該改的沒改 → 改動正確率下降，但不算不該改", () => {
    const videoUntouched = task({ key: "k2", title: "錄 demo 影片" });
    const s = scoreRevise(baseCase, keys, [unchangedFlow, videoUntouched, interview], nameById);
    expect(s.unexpectedChanges).toBe(0);
    expect(totalsOfRevise([s]).changeAccuracy).toBe("0%");
  });

  it("可有可無的任務被填了負責人 → 亂填；沒人負責就沒問題", () => {
    const poster = (owners: DraftTask["assignees"]) =>
      task({ key: "n3", title: "做海報", assignees: owners });
    const bad = scoreRevise(
      baseCase,
      keys,
      [unchangedFlow, videoDone, interview, poster([{ memberId: A, part: null }])],
      nameById,
    );
    expect(bad.wrongOwnerFills).toBe(1);
    const ok = scoreRevise(
      baseCase,
      keys,
      [unchangedFlow, videoDone, interview, poster([])],
      nameById,
    );
    expect(ok.wrongOwnerFills).toBe(0);
    expect(ok.extra).toEqual([]);
  });

  it("沒抓到該新增的任務、多出不相關的任務", () => {
    const other = task({ key: "n4", title: "買零食" });
    const s = scoreRevise(baseCase, keys, [unchangedFlow, videoDone, other], nameById);
    expect(s.added[0]!.matched).toBeNull();
    expect(s.extra).toEqual([{ title: "買零食", owners: [] }]);
  });

  it("新增了其他 Milestone 的工作 → 記為其他 Milestone，不算多出", () => {
    const withScope: ReviseCase = {
      ...baseCase,
      outOfScope: [{ title: "使用者測試", keywords: ["測試"] }],
    };
    const test = task({ key: "n5", title: "做使用者測試", assignees: [{ memberId: A, part: null }] });
    const s = scoreRevise(withScope, keys, [unchangedFlow, videoDone, interview, test], nameById);
    expect(s.otherMilestone).toEqual([{ title: "做使用者測試", sameAs: "使用者測試" }]);
    expect(s.extra).toEqual([]);
    expect(totalsOfRevise([s]).otherMilestone).toBe(1);
  });

  it("沒有 outOfScope 的案例不受影響", () => {
    const s = scoreRevise(baseCase, keys, [unchangedFlow, videoDone, interview], nameById);
    expect(s.otherMilestone).toEqual([]);
    expect(totalsOfRevise([s]).otherMilestone).toBe(0);
  });
});
