// owner：D
import { describe, expect, it } from "vitest";
import {
  FREQUENCY_PRESETS,
  frequencyEditable,
  suggestFrequency,
} from "@/lib/rules/suggest-frequency";

const today = "2026-11-30";
const every = (deadline: string) => suggestFrequency(deadline, today).reportEveryDays;

describe("suggestFrequency", () => {
  it("剩 7 天以內 → 每 1 天", () => {
    expect(every("2026-12-01")).toBe(1);
    expect(every("2026-12-07")).toBe(1);
  });
  it("今天截止或已過期 → 每 1 天", () => {
    expect(every(today)).toBe(1);
    expect(every("2026-11-20")).toBe(1);
  });
  it("剩 8–21 天 → 每 3 天", () => {
    expect(every("2026-12-08")).toBe(3);
    expect(every("2026-12-21")).toBe(3);
  });
  it("剩 22 天以上 → 每 7 天", () => {
    expect(every("2026-12-22")).toBe(7);
    expect(every("2027-01-20")).toBe(7);
  });
  it("reportTime 一律 23:59（12/13）", () => {
    expect(suggestFrequency("2026-12-10", today).reportTime).toBe("23:59");
  });
  it("建議值一定是畫面上的預設選項之一", () => {
    const presets: number[] = FREQUENCY_PRESETS.map((p) => p.reportEveryDays);
    for (const d of ["2026-11-01", "2026-12-03", "2026-12-10", "2027-03-01"]) {
      expect(presets).toContain(every(d));
    }
  });
});

describe("frequencyEditable（分工生效後 24 小時內可以改）", () => {
  const created = "2026-12-13T04:00:00.000Z";
  it("24 小時內可以改，到了就鎖住", () => {
    expect(frequencyEditable(created, Date.parse(created) + 23 * 3600_000)).toBe(true);
    expect(frequencyEditable(created, Date.parse(created) + 24 * 3600_000 - 1)).toBe(true);
    expect(frequencyEditable(created, Date.parse(created) + 24 * 3600_000)).toBe(false);
  });
});
