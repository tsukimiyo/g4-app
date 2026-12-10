// owner: D | 時光機的「顯示用時間」：快轉後，畫面上的時間與日期要跟「專題時間」對得起來。
//
// 時光機不改時鐘，而是把專題的紀錄往前推（時間點推 N 分鐘、日期每滿 24 小時推一天），
// 所以讀出來的時間比專題時間早。顯示前把快轉量加回去：
// - 時間點（ISO）：+ N 分鐘
// - 日期（YYYY-MM-DD）：+ 滿幾天
// - 「現在」：真實時間 + N 分鐘（projectNow）；「今天」：專題時間的台北日期
// 只改顯示；計算（逾期、倒數）用的兩邊一起平移，結果不變。一般專題 N = 0，什麼都不變。
//
// 用法：畫面拿到資料後先用 shiftIso／shiftDate（或整份資料的 shiftXxx）轉換，
// 再把 projectNow(shift) 當成 now 傳給 dateTimeLabel 這類標籤函式。
import { todayInTaipei } from "@/lib/time";
import { projectNow } from "./project-clock";
import { useTestProject } from "./use-test-project";

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

/** 時間點加上快轉量 */
export function shiftIso(iso: string, shiftMinutes: number): string {
  if (!shiftMinutes) return iso;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms + shiftMinutes * MINUTE_MS).toISOString() : iso;
}

export function shiftIsoOrNull<T extends string | null | undefined>(
  iso: T,
  shiftMinutes: number,
): T {
  return (iso ? shiftIso(iso, shiftMinutes) : iso) as T;
}

/** 日期加上快轉滿幾天（與 week2_time_travel 往前推的天數一致） */
export function shiftDate(ymd: string, shiftMinutes: number): string {
  const days = Math.floor(shiftMinutes / DAY_MINUTES);
  if (!days) return ymd;
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  return Number.isFinite(ms)
    ? new Date(ms + days * DAY_MINUTES * MINUTE_MS).toISOString().slice(0, 10)
    : ymd;
}

/** 專題時間的「今天」（台北日期） */
export function projectToday(shiftMinutes: number, now: Date = new Date()): string {
  return todayInTaipei(projectNow(shiftMinutes, now));
}

/** 這個專題已經快轉幾分鐘；不是測試專題或還在讀取 = 0 */
export function useTimeShift(pid: string): number {
  return useTestProject(pid)?.timeShiftMinutes ?? 0;
}
