// owner：D
import { describe, expect, it } from "vitest";
import { reportCounts, reviewCounts } from "@/lib/rules/contribution-counts";
import type { ScheduleTask } from "@/lib/rules/report-schedule";

const at = (iso: string) => Date.parse(iso);
const p = (d: string) => at(`2026-12-${d}T15:59:00Z`);
// 12/1 設定每 2 天、截止 12/11 → 5 期
const schedule: ScheduleTask = {
  reportEveryDays: 2,
  reportTime: "23:59",
  anchorAt: "2026-12-01T02:00:00Z",
  progress: 50,
  deadline: "2026-12-11",
};
const END = at("2026-12-20T00:00:00Z");

describe("reportCounts", () => {
  it("一期算一次；共同負責兩個人都算", () => {
    const counts = reportCounts(
      [{ schedule, assigneeIds: ["a", "b"], filled: [p("03"), p("07")], completedAt: null }],
      END,
    );
    expect(counts.get("a")).toEqual({ done: 2, due: 5 });
    expect(counts.get("b")).toEqual({ done: 2, due: 5 });
  });
  it("還沒到的期次不算；提早回報的下一期等到期才算", () => {
    const counts = reportCounts(
      [{ schedule, assigneeIds: ["a"], filled: [p("03"), p("05")], completedAt: null }],
      p("04"),
    );
    expect(counts.get("a")).toEqual({ done: 1, due: 1 });
  });
  it("完工後的期次不算", () => {
    const counts = reportCounts(
      [{ schedule, assigneeIds: ["a"], filled: [p("03"), p("05")], completedAt: p("05") + 1000 }],
      END,
    );
    expect(counts.get("a")).toEqual({ done: 2, due: 2 });
  });
  it("改頻率前已回報的期次也算進應完成", () => {
    const old = at("2026-12-02T15:59:00Z");
    const counts = reportCounts(
      [{ schedule, assigneeIds: ["a"], filled: [old], completedAt: null }],
      END,
    );
    expect(counts.get("a")).toEqual({ done: 1, due: 6 });
  });
  it("多個任務加總", () => {
    const counts = reportCounts(
      [
        { schedule, assigneeIds: ["a"], filled: [p("03")], completedAt: null },
        { schedule: { ...schedule, reportEveryDays: null }, assigneeIds: ["a"], filled: [], completedAt: null },
        { schedule, assigneeIds: ["a", "a"], filled: [], completedAt: null },
      ],
      END,
    );
    expect(counts.get("a")).toEqual({ done: 1, due: 10 });
  });
});

describe("reviewCounts", () => {
  it("做完幾個／被指派幾個", () => {
    const counts = reviewCounts([
      { reviewerId: "a", reviewed: true },
      { reviewerId: "a", reviewed: false },
      { reviewerId: "b", reviewed: true },
    ]);
    expect(counts.get("a")).toEqual({ done: 1, due: 2 });
    expect(counts.get("b")).toEqual({ done: 1, due: 1 });
  });
});
