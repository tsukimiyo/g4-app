// owner：D（Week 3）
import { describe, expect, it } from "vitest";
import {
  planEventSync,
  START_BACKDATE_LIMIT_MS,
  type EventCandidate,
  type ExistingEvent,
} from "@/lib/rules/event-sync";

const NOW = 1_000_000_000;
const cand = (over: Partial<EventCandidate> = {}): EventCandidate => ({
  projectId: "p",
  taskId: "t1",
  reason: "report_missed",
  sourceKey: "report_missed:t1:c1",
  startedAt: NOW - 60_000,
  involvedMemberIds: ["a"],
  ...over,
});
const ev = (over: Partial<ExistingEvent> = {}): ExistingEvent => ({
  id: "e1",
  projectId: "p",
  taskId: "t1",
  sourceKey: "report_missed:t1:c1",
  reason: "report_missed",
  terminal: false,
  coordinatorId: null,
  adoptedProposalId: null,
  ...over,
});

describe("planEventSync", () => {
  it("新的情況 → 新增；已經有的不重複新增", () => {
    expect(planEventSync([cand()], [], NOW)).toEqual({ resolve: [], insert: [cand()] });
    expect(planEventSync([cand()], [ev()], NOW)).toEqual({ resolve: [], insert: [] });
  });
  it("結束過的同一件事不會重新開", () => {
    expect(planEventSync([cand()], [ev({ terminal: true })], NOW).insert).toEqual([]);
  });
  it("同一項任務同時只開一件：取最早發生的；已有進行中的就先不開", () => {
    const deadline = cand({
      reason: "deadline_passed",
      sourceKey: "deadline_passed:t1",
      startedAt: NOW - 30_000,
    });
    expect(planEventSync([deadline, cand()], [], NOW).insert.map((c) => c.sourceKey)).toEqual([
      "report_missed:t1:c1",
    ]);
    expect(planEventSync([cand(), deadline], [ev()], NOW).insert).toEqual([]);
  });
  it("情況消失、沒人協調、沒採用方案 → 自動結束，同一項任務的新情況接著開", () => {
    const next = cand({ reason: "deadline_passed", sourceKey: "deadline_passed:t1" });
    expect(planEventSync([next], [ev()], NOW)).toEqual({ resolve: ["e1"], insert: [next] });
  });
  it("有人協調中或已採用方案 → 不自動結束；求助沒人接也不動", () => {
    expect(planEventSync([], [ev({ coordinatorId: "b" })], NOW).resolve).toEqual([]);
    expect(planEventSync([], [ev({ adoptedProposalId: "p1" })], NOW).resolve).toEqual([]);
    expect(
      planEventSync([], [ev({ reason: "help_unanswered", sourceKey: "help_unanswered:g" })], NOW)
        .resolve,
    ).toEqual([]);
  });
  it("開始時間最多往前算 1 小時", () => {
    const old = cand({ startedAt: NOW - 3 * 24 * 3600_000 });
    expect(planEventSync([old], [], NOW).insert[0]!.startedAt).toBe(NOW - START_BACKDATE_LIMIT_MS);
  });
  it("不同專題的同名 key 分開算", () => {
    const other = cand({ projectId: "q" });
    expect(planEventSync([other], [ev()], NOW).insert).toEqual([other]);
  });
});
