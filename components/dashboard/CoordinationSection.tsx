"use client";

// owner: D（12/8 組上決議）| 個人頁最上方的「需要協調」：橘色倒數 24 小時（Week 3 從 12 小時改），過了轉紅色（Agent 介入）。
// 「我來協調」「Agent 方案」要等 Week 3 的事件頁，先顯示（尚未開放）。
import Link from "next/link";
import { useEffect, useState } from "react";
import type { CoordinationEvent } from "@/lib/schemas/week2-coordination";
import { projectNow } from "@/components/time-machine/project-clock";
import { coordinationStage, dateTimeLabel } from "./dashboard-model";

const reasonText: Record<CoordinationEvent["reason"], string> = {
  disputed: "重新回報後，第二位組員檢查仍有疑問",
  missed: "被提出疑問後，沒有在期限內重新回報",
  report_missed: "超過回報時間又過了 24 小時，還是沒有人回報",
  check_missed: "截止前檢查超過 12 小時，還是沒有人回報",
  deadline_passed: "任務截止日已經過了，還沒有完工",
};

/** 每秒更新一次的倒數；只重繪這一小塊 */
function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function CoordinationCard({
  pid,
  event,
  shiftMinutes,
}: {
  pid: string;
  event: CoordinationEvent;
  shiftMinutes: number;
}) {
  // 時光機：event 的時間已經加上快轉量（shiftDashboardData），「現在」也用專題時間
  const now = projectNow(shiftMinutes, useNow());
  const stage = coordinationStage(event.deadlineAt, now);
  const tone = stage.escalated
    ? { box: "border-danger bg-danger-soft", text: "text-danger", chip: "bg-danger" }
    : { box: "border-warn bg-warn-soft", text: "text-warn", chip: "bg-warn" };
  const owners = event.assignees.map((a) => a.displayName).join("、") || "未指定";
  return (
    <article
      aria-label={`需要協調：${event.taskTitle}`}
      className={`space-y-2 rounded-card border-2 p-3 ${tone.box}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className={`text-xs font-bold ${tone.text}`}>
          {stage.escalated ? "需要協調・Agent 介入" : "需要協調"}
        </p>
        <span
          role="timer"
          aria-live="off"
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums text-surface ${tone.chip}`}
        >
          {stage.label}
        </span>
      </div>
      <div>
        <p className="break-words text-base font-bold">{event.taskTitle}</p>
        <p className="text-xs text-ink-muted">
          {event.milestoneName}・負責人 {owners}
        </p>
      </div>
      <p className="text-sm">{reasonText[event.reason]}。</p>
      <p className="text-xs text-ink-muted">
        {stage.escalated
          ? `24 小時內沒有協調完成，接下來由 Agent 提出方案（${dateTimeLabel(event.deadlineAt, now)} 起）。`
          : `${dateTimeLabel(event.deadlineAt, now)} 前沒有人協調，就會由 Agent 介入。`}
      </p>
      <div className="flex gap-2">
        <Link
          href={`/p/${encodeURIComponent(pid)}/milestones/${encodeURIComponent(event.milestoneId)}`}
          className="flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-line bg-surface px-4 text-sm font-bold"
        >
          查看任務
        </Link>
        <button
          type="button"
          disabled
          className="min-h-10 flex-1 cursor-not-allowed whitespace-nowrap rounded-lg bg-ink/40 px-2 text-sm font-bold text-surface"
        >
          {stage.escalated ? "看 Agent 方案" : "我來協調"}（尚未開放）
        </button>
      </div>
    </article>
  );
}

export function CoordinationSection({
  pid,
  events,
  shiftMinutes = 0,
}: {
  pid: string;
  events: readonly CoordinationEvent[];
  /** 時光機快轉的分鐘數（測試專題）；events 的時間要已經加上 */
  shiftMinutes?: number;
}) {
  return (
    <section aria-label="需要協調" className="space-y-2 pt-4">
      <h2 className="flex items-center gap-1.5 text-lg font-bold text-ink">
        需要協調
        {events.length > 0 && (
          <span className="rounded-full bg-danger px-1.5 text-xs leading-5 text-surface">
            {events.length}
          </span>
        )}
      </h2>
      {events.length > 0 ? (
        <p className="text-xs text-ink-muted">這是全組的事：有人卡住了，需要一位組員出來協調。</p>
      ) : (
        <p className="py-1 text-sm text-ink-muted">目前沒有需要協調的事。</p>
      )}
      {events.map((event) => (
        <CoordinationCard key={event.key} pid={pid} event={event} shiftMinutes={shiftMinutes} />
      ))}
    </section>
  );
}
