// 畫面上的時間文字，一律以 Asia/Taipei 計算。owner：B
import { TIME_ZONE, todayInTaipei } from "@/lib/time";

/** 今天 → "20:15"；其他天 → "12/3 20:15" */
export function timeLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const hm = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  const day = todayInTaipei(date);
  return day === todayInTaipei(now) ? hm : `${shortDate(day)} ${hm}`;
}

/** "2026-12-03" → "12/3" */
export function shortDate(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;
}
