// owner：D（時光機）
import { describe, expect, it } from "vitest";
import {
  duesAround,
  firstDueAt,
  missedReportPeriod,
  nextReportAt,
} from "@/lib/rules/report-schedule";
import { shiftLabel } from "@/lib/schemas/week2-time-machine";

const H = 3_600_000;

describe("report schedule with time shift", () => {
  it("shifting the anchor back by Δ and passing shiftMs = Δ moves every due back by exactly Δ", () => {
    const anchor = "2026-12-07T14:30:00Z"; // 台北 12/7 22:30
    const base = firstDueAt(anchor, 1, "21:00");
    expect(new Date(base).toISOString()).toBe("2026-12-08T13:00:00.000Z");
    for (const hours of [1, 2, 3, 12, 25]) {
      const shift = hours * H;
      const moved = new Date(Date.parse(anchor) - shift).toISOString();
      expect(firstDueAt(moved, 1, "21:00", shift)).toBe(base - shift);
      // 不加 shiftMs 的話，起算日沒變就不會前進（這就是需要 shiftMs 的原因）
      if (hours < 8) expect(firstDueAt(moved, 1, "21:00")).toBe(base);
    }
  });

  it("after fast-forwarding past the due time, the report becomes overdue", () => {
    const now = Date.parse("2026-12-08T12:00:00Z"); // 台北 20:00，21:00 要回報
    const task = {
      reportEveryDays: 1,
      reportTime: "21:00",
      anchorAt: "2026-12-07T14:30:00Z",
      progress: 25,
    };
    expect(nextReportAt(task, now, new Set())).toEqual({
      dueAt: Date.parse("2026-12-08T13:00:00Z"),
      overdue: false,
      deadlineCheck: false,
    });
    const shift = 2 * H; // 快轉 2 小時
    const shifted = {
      ...task,
      anchorAt: new Date(Date.parse(task.anchorAt) - shift).toISOString(),
      shiftMs: shift,
    };
    expect(nextReportAt(shifted, now, new Set())).toEqual({
      dueAt: Date.parse("2026-12-08T11:00:00Z"),
      overdue: true,
      deadlineCheck: false,
    });
    expect(duesAround({ ...shifted }, now).last).toBe(Date.parse("2026-12-08T11:00:00Z"));
  });
});

describe("shiftLabel", () => {
  it("formats accumulated minutes", () => {
    expect(shiftLabel(0)).toBe("0 小時");
    expect(shiftLabel(120)).toBe("2 小時");
    expect(shiftLabel(1440 + 120)).toBe("1 天 2 小時");
    expect(shiftLabel(2 * 1440 + 30)).toBe("2 天 30 分鐘");
  });
});

describe("missedReportPeriod（補回報期限＝截止後 24 小時，12/13 從 26 小時改）", () => {
  const H = 3_600_000;
  // 台北 12/7 22:30 設定每天 21:00 → 第 1 期 12/8 21:00（13:00Z）
  const task = {
    reportEveryDays: 1,
    reportTime: "21:00",
    anchorAt: "2026-12-07T14:30:00Z",
    progress: 25,
  };
  const p1 = Date.parse("2026-12-08T13:00:00Z");
  it("opens only after due + 24h with no report", () => {
    expect(missedReportPeriod(task, p1 + 24 * H - 1, new Set(), null)).toBeNull();
    expect(missedReportPeriod(task, p1 + 24 * H, new Set(), null)).toBe(p1);
    // 還是從第一個沒回報的期次算，不會每天重新計時
    expect(missedReportPeriod(task, p1 + 3 * 24 * H, new Set(), null)).toBe(p1);
  });
  it("any later report moves the start point; filled periods are skipped", () => {
    // 第 1 期遲交（期限後 5 小時）→ 從第 2 期算
    expect(missedReportPeriod(task, p1 + 30 * H, new Set([p1]), p1 + 5 * H)).toBeNull();
    expect(missedReportPeriod(task, p1 + 24 * H + 24 * H, new Set([p1]), p1 + 5 * H)).toBe(
      p1 + 24 * H,
    );
    // 提早回報了第 1 期 → 從第 2 期算
    expect(missedReportPeriod(task, p1 + 24 * H, new Set([p1]), p1 - 3 * H)).toBeNull();
    // 只交了自由回報（不填期次）也算有出現
    expect(missedReportPeriod(task, p1 + 27 * H, new Set(), p1 + 2 * H)).toBeNull();
  });
  it("ignores tasks without a frequency or already completed", () => {
    expect(
      missedReportPeriod({ ...task, reportEveryDays: null }, p1 + 99 * H, new Set(), null),
    ).toBeNull();
    expect(missedReportPeriod({ ...task, progress: 100 }, p1 + 99 * H, new Set(), null)).toBeNull();
  });
});

describe("project clock", () => {
  it("shows the fast-forwarded date and time in Taipei", async () => {
    const { clockLabel, projectNow } = await import("@/components/time-machine/project-clock");
    const now = new Date("2026-12-08T13:30:00Z"); // 台北 12/8（二）21:30
    expect(clockLabel(now)).toBe("12/8（二）21:30");
    expect(clockLabel(projectNow(150, now))).toBe("12/9（三）00:00");
    expect(clockLabel(projectNow(1440 + 60, now))).toBe("12/9（三）22:30");
  });
});
