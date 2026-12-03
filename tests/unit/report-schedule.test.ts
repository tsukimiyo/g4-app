// owner：D
import { describe, expect, it } from "vitest";
import {
  duesAround,
  firstDueAt,
  nextReportAt,
  remindersDue,
  routinePeriod,
  type ScheduleTask,
} from "@/lib/rules/report-schedule";

const at = (iso: string) => Date.parse(iso);
// 12/3 10:00（台北）設定每 3 天 21:00 → 第 1 期 12/6 21:00（台北）= 12/6 13:00Z
const task: ScheduleTask = {
  reportEveryDays: 3,
  reportTime: "21:00",
  anchorAt: "2026-12-03T02:00:00Z",
  progress: 25,
};
const D1 = at("2026-12-06T13:00:00Z");
const D2 = at("2026-12-09T13:00:00Z");
const none = new Set<number>();

describe("firstDueAt / duesAround", () => {
  it("以台北日期起算，不是 UTC 日期", () => {
    // 台北 12/3 07:00 = UTC 12/2 23:00，仍算 12/3
    expect(firstDueAt("2026-12-02T23:00:00Z", 3, "21:00")).toBe(D1);
    expect(firstDueAt(task.anchorAt, 7, "08:30")).toBe(at("2026-12-10T00:30:00Z"));
  });
  it("第 1 期之前沒有 last", () => {
    expect(duesAround({ ...task, reportEveryDays: 3 }, at("2026-12-05T00:00:00Z"))).toEqual({
      last: null,
      next: D1,
    });
  });
  it("剛好在截止時間算已過", () => {
    expect(duesAround({ ...task, reportEveryDays: 3 }, D1)).toEqual({ last: D1, next: D2 });
    expect(duesAround({ ...task, reportEveryDays: 3 }, D2 - 1)).toEqual({ last: D1, next: D2 });
  });
});

describe("routinePeriod", () => {
  it("第 1 期之前回報 → 第 1 期", () => {
    expect(routinePeriod(task, at("2026-12-04T00:00:00Z"), none)).toBe(D1);
  });
  it("已過截止還沒人回報 → 補那一期", () => {
    expect(routinePeriod(task, D1 + 3600_000, none)).toBe(D1);
  });
  it("最近一期已回報 → 下一期（提早回報）", () => {
    expect(routinePeriod(task, D1 + 3600_000, new Set([D1]))).toBe(D2);
  });
  it("沒設定頻率 → null", () => {
    expect(routinePeriod({ ...task, reportEveryDays: null }, D1, none)).toBeNull();
  });
});

describe("nextReportAt", () => {
  it("還沒到第 1 期", () => {
    expect(nextReportAt(task, at("2026-12-04T00:00:00Z"), none)).toEqual({
      dueAt: D1,
      overdue: false,
    });
  });
  it("逾時未回報 → overdue", () => {
    expect(nextReportAt(task, D1 + 1, none)).toEqual({ dueAt: D1, overdue: true });
  });
  it("已提早回報下一期 → 再下一期", () => {
    expect(nextReportAt(task, D1 + 1, new Set([D1, D2]))).toEqual({
      dueAt: D2 + 3 * 86400_000,
      overdue: false,
    });
  });
  it("已完工或沒設定頻率 → null", () => {
    expect(nextReportAt({ ...task, progress: 100 }, D1, none)).toBeNull();
    expect(nextReportAt({ ...task, reportEveryDays: null }, D1, none)).toBeNull();
  });
});

describe("remindersDue", () => {
  it("還沒到截止 → 不提醒", () => {
    expect(remindersDue(task, D1 - 1, none)).toEqual([]);
  });
  it("截止後 → 回報提醒；滿 2 小時 → 再加逾時提醒", () => {
    expect(remindersDue(task, D1, none)).toEqual([{ kind: "report_due", period: D1 }]);
    expect(remindersDue(task, D1 + 2 * 3600_000 - 1, none)).toHaveLength(1);
    expect(remindersDue(task, D1 + 2 * 3600_000, none)).toEqual([
      { kind: "report_due", period: D1 },
      { kind: "report_overdue", period: D1 },
    ]);
  });
  it("已回報或已完工 → 不提醒", () => {
    expect(remindersDue(task, D1 + 3 * 3600_000, new Set([D1]))).toEqual([]);
    expect(remindersDue({ ...task, progress: 100 }, D1 + 3 * 3600_000, none)).toEqual([]);
  });
});
