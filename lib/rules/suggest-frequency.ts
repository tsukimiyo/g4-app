// 回報頻率建議。owner：D
// 測試：tests/unit/suggest-frequency.test.ts
import { daysBetween } from "@/lib/time";

/** 預設回報時間 */
export const DEFAULT_REPORT_TIME = "21:00";

/**
 * 依「今天到截止日」的天數（daysBetween(today, deadline)）：
 * - ≤ 7 天 → 每 1 天（已過期或今天截止也是這一檔）
 * - ≤ 21 天 → 每 3 天
 * - 更長 → 每 7 天
 * 時間預設 21:00。
 */
export function suggestFrequency(
  deadline: string,
  today: string,
): { reportEveryDays: number; reportTime: string } {
  const days = daysBetween(today, deadline);
  const reportEveryDays = days <= 7 ? 1 : days <= 21 ? 3 : 7;
  return { reportEveryDays, reportTime: DEFAULT_REPORT_TIME };
}

/** 畫面上的三個預設選項（spec-changes #32；另有「自訂」每 N 天、幾點） */
export const FREQUENCY_PRESETS = [
  { label: "1 天", reportEveryDays: 1 },
  { label: "3 天", reportEveryDays: 3 },
  { label: "一週", reportEveryDays: 7 },
] as const;
