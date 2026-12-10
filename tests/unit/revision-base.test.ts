// owner：D（Week 3）
import { describe, expect, it } from "vitest";
import { clearStaleEvidence, revisionBase } from "@/lib/rules/revision-base";
import type { DraftTask } from "@/lib/schemas/division";

const task = (key: string, over: Partial<DraftTask> = {}): DraftTask => ({
  key,
  taskId: null,
  title: key,
  assignees: [],
  deadline: null,
  deadlineText: null,
  evidence: [1, 2],
  confidence: null,
  reportEveryDays: null,
  reportTime: "21:00",
  ...over,
});
const active = task("active", {
  taskId: "6f1c1b2e-7d4f-4a8b-9c3d-2e1f0a9b8c7d",
  confidence: "high",
});
const manual = task("manual");
const suggestion = task("ai", { confidence: "low" });

describe("revisionBase", () => {
  it("已生效與手動的任務算已有分工；上一份匯入還沒生效的 AI 建議與問題會被取代", () => {
    expect(
      revisionBase({
        tasks: [active, suggestion, manual],
        openQuestions: ["誰做簡報？"],
        importId: "i1",
      }),
    ).toEqual({ tasks: [active, manual], openQuestions: [] });
  });
  it("手動草稿（沒有匯入）全部保留", () => {
    expect(revisionBase({ tasks: [manual], openQuestions: ["q"], importId: null })).toEqual({
      tasks: [manual],
      openQuestions: ["q"],
    });
  });
  it("只有 AI 建議 → 沒有分工，改走新增", () => {
    expect(revisionBase({ tasks: [suggestion], openQuestions: [], importId: "i1" }).tasks).toEqual(
      [],
    );
    expect(revisionBase({ tasks: [], openQuestions: [], importId: null }).tasks).toEqual([]);
  });
});

describe("clearStaleEvidence", () => {
  it("這次沒改到的任務清空依據，改到或新增的保留", () => {
    const out = clearStaleEvidence(
      [active, manual, task("new", { evidence: [3] })],
      ["manual", "new"],
    );
    expect(out.map((t) => t.evidence)).toEqual([[], [1, 2], [3]]);
    expect(out[0]).toEqual({ ...active, evidence: [] });
  });
});
