"use client";

// owner: D | 測試專題：每個分頁最上方提示「測試專題・已快轉…」，點一下到時光機
import Link from "next/link";
import { clockLabel, projectNow, useMinuteClock } from "./project-clock";
import { useTestProject } from "./use-test-project";

export function TestProjectBanner({ pid }: { pid: string }) {
  const state = useTestProject(pid);
  const now = useMinuteClock();
  if (!state?.isTest) return null;
  return (
    <Link
      href={`/p/${encodeURIComponent(pid)}/other#time-machine`}
      className="flex items-center gap-2 bg-info-soft px-5 py-1.5 text-xs font-bold text-info"
    >
      <span className="flex-1">
        測試專題
        {state.timeShiftMinutes > 0
          ? `・專題時間 ${clockLabel(projectNow(state.timeShiftMinutes, now))}`
          : ""}
      </span>
      <span>時光機 ›</span>
    </Link>
  );
}
