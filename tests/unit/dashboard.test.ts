import { describe, expect, it } from "vitest";
import type { MyTask } from "@/lib/schemas/week2-chat";
import {
  deadlineLabel,
  nextReportLabel,
  isTaskLocked,
  reportStatusLabel,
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
    // 12/9：寫清楚是「任務」的截止日
    expect(deadlineLabel(base, "2026-12-03")).toBe("任務今天截止（12/3）");
    expect(deadlineLabel(base, "2026-12-02")).toBe("任務明天截止（12/3）");
    expect(deadlineLabel(base, "2026-11-30")).toBe("任務截止 12/3（還有 3 天）");
    expect(deadlineLabel(base, "2026-12-05")).toBe("任務截止日已過 2 天（12/3）");
  });
  it("does not mark completed tasks overdue", () => {
    expect(deadlineLabel({ ...base, progress: 100 }, "2026-12-05")).toBe("任務截止 12/3");
  });
  it("report status is a separate line: overdue duration, next time, or set frequency first", () => {
    const now = new Date("2026-12-04T01:00:00Z"); // 台北 12/4 09:00
    const task = {
      ...base,
      reportEveryDays: 1,
      nextReportAt: "2026-12-03T13:00:00Z",
      reportOverdue: true,
    };
    expect(reportStatusLabel(task, now)).toBe("回報已逾期 12 小時（應於 12/3 21:00 回報）");
    expect(reportStatusLabel({ ...task, nextReportAt: "2026-12-01T13:00:00Z" }, now)).toBe(
      "回報已逾期 2 天（應於 12/1 21:00 回報）",
    );
    expect(reportStatusLabel({ ...task, nextReportAt: "2026-12-04T00:40:00Z" }, now)).toBe(
      "回報已逾期 20 分鐘（應於 今天 12/4 08:40 回報）",
    );
    expect(
      reportStatusLabel(
        { ...task, reportOverdue: false, nextReportAt: "2026-12-04T13:00:00Z" },
        now,
      ),
    ).toBe("下次回報 今天 12/4 21:00");
    expect(reportStatusLabel(base, now)).toBe("設定回報頻率後才能回報");
    // 完工的任務在 Milestone 結束之前還能回報，結束之後才鎖住
    expect(reportStatusLabel({ ...task, progress: 100 }, now)).toBe("已完工，有變動可以再回報");
    expect(reportStatusLabel({ ...task, progress: 100, milestoneEnded: true }, now)).toBe("已完工");
    expect(isTaskLocked({ progress: 100, milestoneEnded: false })).toBe(false);
    expect(isTaskLocked({ progress: 90, milestoneEnded: true })).toBe(false);
  });
  it("labels deadline checks from the server without replacing routine scheduling", () => {
    const now = new Date("2026-12-02T01:00:00Z");
    const task = {
      ...base,
      reportEveryDays: 3,
      nextReportAt: "2026-12-03T13:00:00Z",
      deadlineCheck: true,
    };
    expect(reportStatusLabel(task, now)).toBe("截止前回報 明天 12/3 21:00");
    expect(
      reportStatusLabel({ ...task, reportOverdue: true }, new Date("2026-12-04T01:00:00Z")),
    ).toBe("截止前回報已逾期 12 小時（12/3 21:00）");
    expect(reportStatusLabel({ ...task, nextReportAt: null }, now)).toBe("回報時間待排程");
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
