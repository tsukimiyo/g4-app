// owner：D
import { describe, expect, it } from "vitest";
import {
  CHECK_GRACE_MS,
  deadlineCheckAt,
  deadlineCheckDays,
  duePeriods,
  milestoneDays,
  duesAround,
  firstDueAt,
  isDeadlineCheck,
  missedGraceMs,
  missedReportPeriod,
  noteRequired,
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
      deadlineCheck: false,
    });
  });
  it("逾時未回報 → overdue", () => {
    expect(nextReportAt(task, D1 + 1, none)).toEqual({
      dueAt: D1,
      overdue: true,
      deadlineCheck: false,
    });
  });
  it("已提早回報下一期 → 再下一期", () => {
    expect(nextReportAt(task, D1 + 1, new Set([D1, D2]))).toEqual({
      dueAt: D2 + 3 * 86400_000,
      overdue: false,
      deadlineCheck: false,
    });
  });
  it("已完工或沒設定頻率 → null", () => {
    expect(nextReportAt({ ...task, progress: 100 }, D1, none)).toBeNull();
    expect(nextReportAt({ ...task, reportEveryDays: null }, D1, none)).toBeNull();
  });
});

describe("remindersDue", () => {
  // 12/13：回報日當天 09:00 提醒、隔天 09:00 私下提醒（D1 = 12/6 21:00 台北）
  const MORNING = at("2026-12-06T01:00:00Z"); // 12/6 09:00 台北
  const NEXT_MORNING = at("2026-12-07T01:00:00Z"); // 12/7 09:00 台北
  it("回報日早上 09:00 之前 → 不提醒", () => {
    expect(remindersDue(task, MORNING - 1, none)).toEqual([]);
  });
  it("回報日 09:00 → 今天要回報", () => {
    expect(remindersDue(task, MORNING, none)).toEqual([
      { kind: "report_due", period: D1, deadlineCheck: false },
    ]);
  });
  it("過了截止還沒回報 → 隔天 09:00 才私下提醒", () => {
    expect(remindersDue(task, D1 + 1, none)).toEqual([]);
    expect(remindersDue(task, NEXT_MORNING - 1, none)).toEqual([]);
    expect(remindersDue(task, NEXT_MORNING, none)).toEqual([
      { kind: "report_overdue", period: D1, deadlineCheck: false },
    ]);
  });
  it("時光機快轉後照專題的日期算早上 09:00", () => {
    // 快轉 1 天：資料的時間都往前推 1 天，專題的 12/6 09:00 = 真實 12/5 09:00
    const shifted = { ...task, anchorAt: "2026-12-02T02:00:00Z", shiftMs: 24 * 3600_000 };
    const due = D1 - 24 * 3600_000;
    expect(remindersDue(shifted, MORNING - 24 * 3600_000, none)).toEqual([
      { kind: "report_due", period: due, deadlineCheck: false },
    ]);
  });
  it("已回報或已完工 → 不提醒", () => {
    expect(remindersDue(task, NEXT_MORNING, new Set([D1]))).toEqual([]);
    expect(remindersDue({ ...task, progress: 100 }, NEXT_MORNING, none)).toEqual([]);
  });
});

describe("截止前檢查", () => {
  // 12/2 10:00（台北）生效並設定頻率，截止 12/14 → 期間 12 天，N = 3 → 12/11 21:00
  const base: ScheduleTask = {
    reportEveryDays: 7,
    reportTime: "21:00",
    anchorAt: "2026-12-02T02:00:00Z",
    startAt: "2026-12-02T02:00:00Z",
    deadline: "2026-12-14",
    progress: 25,
  };
  const CHECK = at("2026-12-11T13:00:00Z");
  const W1 = at("2026-12-09T13:00:00Z"); // 每 7 天的第 1 期

  it("N = 總日數 ÷ 4 取整數，最少 1 天（12/15 起沒有上限）", () => {
    expect(deadlineCheckDays(12)).toBe(3);
    expect(deadlineCheckDays(15)).toBe(3);
    expect(deadlineCheckDays(16)).toBe(4);
    expect(deadlineCheckDays(31)).toBe(7);
    expect(deadlineCheckDays(3)).toBe(1);
    expect(deadlineCheckDays(0)).toBe(1);
  });
  it("里程碑總日數含頭尾", () => {
    expect(milestoneDays("2026-12-01", "2026-12-31")).toBe(31);
    expect(milestoneDays("2026-12-14", "2026-12-14")).toBe(1);
    expect(milestoneDays("2026-12-28", "2027-01-03")).toBe(7);
  });
  it("有里程碑：截止日前（里程碑總日數 ÷ 4）天", () => {
    // 里程碑 12/1–12/31（31 天）→ N = 7 → 截止 12/14 前 7 天 = 12/7 21:00（在頻率設定 12/2 之後）
    expect(deadlineCheckAt({ ...base, milestoneDays: 31 })).toBe(at("2026-12-07T13:00:00Z"));
    // 里程碑 3 天 → N = 1 → 12/13 21:00
    expect(deadlineCheckAt({ ...base, milestoneDays: 3 })).toBe(at("2026-12-13T13:00:00Z"));
    // 里程碑 12 天 → N = 3，和任務期間算出來一樣
    expect(deadlineCheckAt({ ...base, milestoneDays: 12 })).toBe(CHECK);
    // N 太大、排到頻率設定之前 → 不排
    expect(deadlineCheckAt({ ...base, milestoneDays: 80 })).toBeNull();
  });
  it("沒有里程碑：用任務期間（生效日到截止日）", () => {
    expect(deadlineCheckAt(base)).toBe(CHECK);
    // 期間 2 天 → N = 1 → 12/3 21:00（每 7 天的第 1 期在 12/9，不合併）
    expect(deadlineCheckAt({ ...base, deadline: "2026-12-04" })).toBe(at("2026-12-03T13:00:00Z"));
    // 期間 30 天 → N = 7（不再限制最多 3 天）
    expect(deadlineCheckAt({ ...base, deadline: "2027-01-01" })).toBe(at("2026-12-25T13:00:00Z"));
  });
  it("往前 24 小時內已有一期一般回報 → 就用那一期", () => {
    // 每 3 天：12/5、12/8、12/11 21:00；截止 12/15 → 檢查 12/12 21:00 → 合併到 12/11
    expect(deadlineCheckAt({ ...base, reportEveryDays: 3, deadline: "2026-12-15" })).toBe(CHECK);
    // 剛好同一天
    expect(deadlineCheckAt({ ...base, reportEveryDays: 3 })).toBe(CHECK);
  });
  it("在頻率設定之前、沒設頻率、沒有截止日 → 不排", () => {
    expect(deadlineCheckAt({ ...base, deadline: "2026-12-02" })).toBeNull();
    expect(deadlineCheckAt({ ...base, reportEveryDays: null })).toBeNull();
    expect(deadlineCheckAt({ ...base, deadline: null })).toBeNull();
  });
  it("時光機快轉後跟著一起往前", () => {
    const shift = 27 * 60 * 60 * 1000; // 1 天 3 小時：時間點往前 27 小時，日期往前 1 天
    const shifted = {
      ...base,
      anchorAt: new Date(Date.parse(base.anchorAt) - shift).toISOString(),
      startAt: new Date(Date.parse(base.anchorAt) - shift).toISOString(),
      deadline: "2026-12-13",
      shiftMs: shift,
    };
    expect(deadlineCheckAt(shifted)).toBe(CHECK - shift);
  });
  it("排進時間表：回報期次、下次回報、提醒", () => {
    expect(
      duesAround(base as ScheduleTask & { reportEveryDays: number }, at("2026-12-10T00:00:00Z")),
    ).toEqual({
      last: W1,
      next: CHECK,
    });
    const filled = new Set([W1]);
    const now = at("2026-12-10T00:00:00Z");
    expect(routinePeriod(base, now, filled)).toBe(CHECK);
    expect(nextReportAt(base, now, filled)).toEqual({
      dueAt: CHECK,
      overdue: false,
      deadlineCheck: true,
    });
    expect(nextReportAt(base, now, none)).toEqual({
      dueAt: W1,
      overdue: true,
      deadlineCheck: false,
    });
    expect(remindersDue(base, at("2026-12-11T01:00:00Z"), filled)).toEqual([
      { kind: "report_due", period: CHECK, deadlineCheck: true },
    ]);
    expect(remindersDue(base, at("2026-12-12T01:00:00Z"), filled)).toEqual([
      { kind: "report_overdue", period: CHECK, deadlineCheck: true },
    ]);
    // 檢查之後回到每 7 天
    expect(nextReportAt(base, now, new Set([W1, CHECK]))?.dueAt).toBe(at("2026-12-16T13:00:00Z"));
    expect(isDeadlineCheck(base, W1)).toBe(false);
  });
  it("只有截止前檢查那一期的第一筆回報要寫說明", () => {
    const now = at("2026-12-10T00:00:00Z"); // 12/9 那期已過
    expect(noteRequired(base, at("2026-12-05T00:00:00Z"), new Set())).toBe(false); // 還在第 1 期
    expect(noteRequired(base, now, new Set([W1]))).toBe(true);
    expect(noteRequired(base, now, new Set([W1, CHECK]))).toBe(false);
    expect(noteRequired({ ...base, progress: 100 }, now, new Set([W1]))).toBe(false);
  });
  it("沒做截止前檢查 12 小時就需要協調（一般回報 24 小時）", () => {
    const filled = new Set([W1]);
    const lastReport = W1 - 60_000;
    expect(missedGraceMs(base, CHECK)).toBe(CHECK_GRACE_MS);
    expect(missedGraceMs(base, W1)).toBe(24 * 60 * 60 * 1000);
    expect(missedReportPeriod(base, CHECK + CHECK_GRACE_MS - 1, filled, lastReport)).toBeNull();
    expect(missedReportPeriod(base, CHECK + CHECK_GRACE_MS, filled, lastReport)).toBe(CHECK);
    // 檢查前回報過（填了 W1 之後又在 12/10 回報）也一樣要做檢查
    expect(
      missedReportPeriod(base, CHECK + CHECK_GRACE_MS, filled, at("2026-12-10T00:00:00Z")),
    ).toBe(CHECK);
  });
});

describe("duePeriods（12/19：貢獻表的應完成期數）", () => {
  // 12/1 10:00（台北）設定每 2 天，截止 12/11 → 12/3、12/5、12/7、12/9、12/11 共 5 期
  const t: ScheduleTask = {
    reportEveryDays: 2,
    reportTime: "23:59",
    anchorAt: "2026-12-01T02:00:00Z",
    progress: 50,
    deadline: "2026-12-11",
  };
  const p = (d: string) => at(`2026-12-${d}T15:59:00Z`);
  it("10 天每 2 天 = 5 期", () => {
    expect(duePeriods(t, at("2026-12-20T00:00:00Z"))).toEqual(
      ["03", "05", "07", "09", "11"].map(p),
    );
  });
  it("只算已經到期的", () => {
    expect(duePeriods(t, p("07"))).toEqual([p("03"), p("05"), p("07")]);
    expect(duePeriods(t, p("07") - 1)).toEqual([p("03"), p("05")]);
  });
  it("完工之後不再算", () => {
    expect(duePeriods(t, at("2026-12-20T00:00:00Z"), p("06"))).toEqual([p("03"), p("05")]);
  });
  it("截止前檢查不在一般期次上 → 多一期", () => {
    // 每 3 天：12/4、12/7、12/10；里程碑 8 天 → N = 2 → 12/9 23:59（離 12/7 超過 24 小時）多一期
    const withCheck = {
      ...t,
      reportEveryDays: 3,
      startAt: "2026-12-01T02:00:00Z",
      milestoneDays: 8,
    };
    expect(duePeriods(withCheck, at("2026-12-20T00:00:00Z"))).toEqual(
      ["04", "07", "09", "10"].map(p),
    );
  });
  it("沒設定頻率 = 沒有期次", () => {
    expect(duePeriods({ ...t, reportEveryDays: null }, at("2026-12-20T00:00:00Z"))).toEqual([]);
  });
});
