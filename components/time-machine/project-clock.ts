// owner: D | 時光機：快轉後「專題裡現在是幾月幾號幾點」（實際時間 + 已快轉的分鐘數，台北時間）
import { useEffect, useState } from "react";
import { TIME_ZONE } from "@/lib/time";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** 例："12/9（三）21:30" */
export function clockLabel(at: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TIME_ZONE,
      month: "numeric",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday!);
  return `${parts.month}/${parts.day}（${WEEKDAYS[weekday]}）${parts.hour}:${parts.minute}`;
}

/** 快轉後的專題時間 */
export function projectNow(shiftMinutes: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + shiftMinutes * 60_000);
}

/** 每 30 秒更新一次的現在時間（顯示到分鐘就夠） */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
