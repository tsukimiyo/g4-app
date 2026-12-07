import { describe, expect, it } from "vitest";
import {
  REPORT_STEPS,
  reportStepIndex,
  reportKind,
  reportHref,
  personalHref,
} from "@/components/report/report-model";
import type { DashboardTask } from "@/components/dashboard/dashboard-model";
const task: DashboardTask = {
  id: "task",
  title: "demo",
  milestoneId: "mid",
  milestoneName: "test",
  deadline: "2026-12-04",
  progress: 25,
  reportEveryDays: null,
};
describe("progress report", () => {
  it("uses the seven exact stages", () =>
    expect(REPORT_STEPS.map(reportStepIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]));
  it("rejects invalid progress", () => expect(() => reportStepIndex(60)).toThrow());
  it("uses free reports when frequency is unset", () =>
    expect(reportKind(task, "routine")).toBe("free"));
  it("allows scheduled entry with frequency", () =>
    expect(reportKind({ ...task, reportEveryDays: 7 }, "routine")).toBe("routine"));
  it("counts every report toward the current period", () =>
    // 12/9：不分例行／自由回報，有設頻率就一律算進目前這一期
    expect(reportKind({ ...task, reportEveryDays: 7 }, "free")).toBe("routine"));
  it("passes mock identity only for demo", () => {
    expect(reportHref("demo", "task", "member")).toContain("member=member");
    expect(reportHref("project", "task", "member")).not.toContain("member=");
    expect(personalHref("demo", "member")).toBe("/p/demo/personal?member=member");
  });
});
