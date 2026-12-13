// 回報頻率建議。owner：D
// 測試：tests/unit/suggest-frequency.test.ts
import { daysBetween } from "@/lib/time";

/** 回報時間：12/13 組上決議，回報日那天 23:59 前回報就好，不能自己設定（資料庫 trigger 也會蓋成 23:59） */
export const DEFAULT_REPORT_TIME = "23:59";

/**
 * 分工生效後多久內可以改回報頻率（12/13）：生效時資料庫先套用建議頻率（migration week3_demo_fixes，
 * 規則與 suggestFrequency 相同），24 小時內負責人可以改，之後鎖住。
 */
export const FREQUENCY_EDIT_MS = 24 * 60 * 60 * 1000;

/** 還能改回報頻率嗎；taskCreatedAt 是任務建立（分工生效）的時間 */
export function frequencyEditable(taskCreatedAt: string, now: number): boolean {
  return now < Date.parse(taskCreatedAt) + FREQUENCY_EDIT_MS;
}

/**
 * 依「今天到截止日」的天數（daysBetween(today, deadline)）：
 * - ≤ 7 天 → 每 1 天（已過期或今天截止也是這一檔）
 * - ≤ 21 天 → 每 3 天
 * - 更長 → 每 7 天
 * 時間一律 23:59。
 */
export function suggestFrequency(
  deadline: string,
  today: string,
): { reportEveryDays: number; reportTime: string } {
  const days = daysBetween(today, deadline);
  const reportEveryDays = days <= 7 ? 1 : days <= 21 ? 3 : 7;
  return { reportEveryDays, reportTime: DEFAULT_REPORT_TIME };
}

/** 畫面上的三個預設選項（spec-changes #32；另有「自訂」每 N 天） */
export const FREQUENCY_PRESETS = [
  { label: "1 天", reportEveryDays: 1 },
  { label: "3 天", reportEveryDays: 3 },
  { label: "一週", reportEveryDays: 7 },
] as const;
