// owner：D（時光機顯示修正）
import { describe, expect, it } from "vitest";
import {
  projectToday,
  shiftDate,
  shiftIso,
  shiftIsoOrNull,
} from "@/components/time-machine/display-time";
import { shiftDashboardData } from "@/components/time-machine/shift-dashboard";
import {
  dateTimeLabel,
  deadlineLabel,
  reportStatusLabel,
} from "@/components/dashboard/dashboard-model";
import type { DashboardData } from "@/components/dashboard/dashboard-data";
import { projectNow } from "@/components/time-machine/project-clock";

const H = 60;
describe("shiftIso / shiftDate / projectToday", () => {
  it("時間點加上快轉的分鐘數；沒快轉原樣回傳", () => {
    expect(shiftIso("2026-12-10T10:00:00.000Z", 3 * H)).toBe("2026-12-10T13:00:00.000Z");
    expect(shiftIso("2026-12-10T10:00:00Z", 0)).toBe("2026-12-10T10:00:00Z");
    expect(shiftIsoOrNull(null, 60)).toBeNull();
  });
  it("日期加上快轉滿幾天（不到一天不動）", () => {
    expect(shiftDate("2026-12-14", 23 * H)).toBe("2026-12-14");
    expect(shiftDate("2026-12-14", 24 * H + 1)).toBe("2026-12-15");
    expect(shiftDate("2026-12-31", 2 * 24 * H)).toBe("2027-01-02");
  });
  it("專題時間的今天（台北）", () => {
    // 台北 12/10 22:00 + 3 小時 = 12/11
    expect(projectToday(3 * H, new Date("2026-12-10T14:00:00Z"))).toBe("2026-12-11");
  });
});

describe("shiftDashboardData + 標籤", () => {
  // 真實時間台北 12/10 18:30，快轉 1 天 3 小時。原本 12/11 21:00 回報、12/15 截止
  const shift = 27 * H;
  const realNow = new Date("2026-12-10T10:30:00Z");
  const raw: DashboardData = {
    title: "測試",
    tasks: [
      {
        id: "t",
        title: "畫流程圖",
        milestoneId: "m",
        milestoneName: "期中",
        deadline: "2026-12-14", // 已被往前推一天
        progress: 25,
        reportEveryDays: 1,
        nextReportAt: "2026-12-10T10:00:00.000Z", // 原本 12/11 13:00Z 往前推 27 小時
        reportOverdue: true,
      } as DashboardData["tasks"][number],
    ],
    coordination: [],
  };
  it("回報時間與截止日跟專題時間對得起來", () => {
    const data = shiftDashboardData(raw, shift);
    const now = projectNow(shift, realNow); // 專題時間 12/11 21:30
    const today = projectToday(shift, realNow);
    expect(today).toBe("2026-12-11");
    expect(data.tasks[0]!.deadline).toBe("2026-12-15");
    expect(reportStatusLabel(data.tasks[0]!, now)).toBe(
      `回報已逾期 30 分鐘（應於 ${dateTimeLabel("2026-12-11T13:00:00.000Z", now)} 回報）`,
    );
    expect(dateTimeLabel(data.tasks[0]!.nextReportAt!, now)).toContain("21:00");
    expect(deadlineLabel(data.tasks[0]!, today)).toContain("12/15");
  });
  it("沒快轉時原封不動", () => {
    expect(shiftDashboardData(raw, 0)).toBe(raw);
  });
});
