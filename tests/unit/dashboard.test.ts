import { describe, expect, it } from "vitest";
import type { MyTask } from "@/lib/schemas/week2-chat";
import {
  deadlineLabel,
  nextReportLabel,
  projectTasks,
  sortDashboardTasks,
} from "@/components/dashboard/dashboard-model";

const base: MyTask = {
  id: "a",
  projectId: "p",
  projectTitle: "專題",
  course: "多媒體",
  milestoneId: "m",
  milestoneName: "階段",
  draftId: "d",
  title: "任務",
  deadline: "2026-12-03",
  progress: 25,
  reportEveryDays: null,
  reportTime: "21:00",
  createdAt: "2026-12-01T00:00:00Z",
  part: null,
};
describe("personal dashboard", () => {
  it("filters to current project and milestone tasks", () => {
    expect(
      projectTasks([base, { ...base, projectId: "q" }, { ...base, milestoneId: null }], "p"),
    ).toEqual([base]);
  });
  it("sorts unfinished before finished without mutating input", () => {
    const completed = { ...base, id: "b", progress: 100 };
    const tasks = [completed, base];
    expect(sortDashboardTasks(tasks)).toEqual([base, completed]);
    expect(tasks[0]).toBe(completed);
  });
  it("labels today and overdue dates", () => {
    expect(deadlineLabel(base, "2026-12-03")).toBe("今天截止");
    expect(deadlineLabel(base, "2026-12-05")).toBe("逾期 2 天");
  });
  it("does not mark completed tasks overdue", () => {
    expect(deadlineLabel({ ...base, progress: 100 }, "2026-12-05")).toBe("截止 12/3");
  });
  it("does not fabricate scheduled time", () => {
    expect(nextReportLabel(base)).toBe("尚未設定");
    expect(nextReportLabel({ ...base, reportEveryDays: 7 })).toBe("待排程");
    expect(nextReportLabel({ ...base, progress: 100 })).toBe("已完工");
  });
  it("uses the server schedule in Taipei time", () => {
    const now = new Date("2026-12-04T01:00:00Z");
    const task = { ...base, reportEveryDays: 3, nextReportAt: "2026-12-05T13:00:00Z" };
    // 12/8 決議：一律帶日期，今天／明天另外標示
    expect(nextReportLabel(task, now)).toBe("明天 12/5 21:00");
    expect(nextReportLabel({ ...task, nextReportAt: "2026-12-04T13:00:00Z" }, now)).toBe(
      "今天 12/4 21:00",
    );
    expect(nextReportLabel({ ...task, nextReportAt: "invalid" }, now)).toBe("待排程");
    expect(nextReportLabel({ ...task, progress: 100 }, now)).toBe("已完工");
  });
});
