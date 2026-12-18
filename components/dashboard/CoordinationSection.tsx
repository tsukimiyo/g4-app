"use client";

// owner: D（12/8 組上決議）| 個人頁最上方的「需要協調」：橘色倒數 24 小時，過了轉紅色（Agent 介入）。
// Week 3 正式事件依後端 severity 與 deadlineAt 呈現；舊 Mock 沒有事件 ID。
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CoordinationEvent } from "@/lib/schemas/week2-coordination";
import { hasChannelNews } from "@/components/chat/chat-data";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { projectNow } from "@/components/time-machine/project-clock";
import { coordinationDisplayStage } from "./dashboard-model";
import { DisputeHistory } from "@/components/events/DisputeHistory";
import { TaEmailWarning } from "@/components/events/TaEmailWarning";
import { eventHref } from "@/components/help/help-data";
import { reviewHref } from "@/components/review/mock-review";
import type { MockHelpCoordinationEvent } from "@/components/help/mock-help";

export type DisplayCoordinationEvent = CoordinationEvent | MockHelpCoordinationEvent;

const reasonText: Record<DisplayCoordinationEvent["reason"], string> = {
  help_unanswered: "求助無人接手",
  disputed: "重新回報後仍有疑問",
  missed: "未在期限內重新回報",
  report_missed: "回報逾期 24 小時，尚未補報",
  check_missed: "截止前回報逾期 12 小時，尚未回報",
  deadline_passed: "任務逾期，尚未完工",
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

/** 12/19：協調聊天室有新訊息或還沒點開過 → 按鈕前面加紅點 */
function useChannelNews(pid: string, channelId: string | null) {
  const [news, setNews] = useState(false);
  const reload = useCallback(
    () => (channelId ? hasChannelNews(pid, channelId) : Promise.resolve(false)).then(setNews),
    [pid, channelId],
  );
  useEffect(() => void reload(), [reload]);
  useLiveRefresh(
    channelId ? [{ table: "messages", filter: `channel_id=eq.${channelId}` }] : [],
    reload,
    { enabled: channelId !== null },
  );
  return news;
}

export function CoordinationCard({
  pid,
  event,
  shiftMinutes,
  memberNames,
}: {
  pid: string;
  event: DisplayCoordinationEvent;
  shiftMinutes: number;
  memberNames?: ReadonlyMap<string, string>;
}) {
  // 時光機：event 的時間已經加上快轉量（shiftDashboardData），「現在」也用專題時間
  const now = projectNow(shiftMinutes, useNow());
  const stage = coordinationDisplayStage(event, now);
  const eventId = event.eventId;
  const red = stage.escalated;
  const coordinating = Boolean(event.coordinatorId);
  const channelId = "channelId" in event ? (event.channelId ?? null) : null;
  const toChat = !red && coordinating && channelId !== null;
  const chatNews = useChannelNews(pid, toChat ? channelId : null);
  const tone = red
    ? {
        box: "border-danger bg-danger-soft",
        text: "text-danger",
        chip: "bg-danger",
      }
    : {
        box: "border-warn bg-warn-soft",
        text: "text-warn",
        chip: "bg-warn",
      };

  const owners = event.assignees.map((a) => a.displayName).join("、") || "未指定";

  return (
    <article
      aria-label={`需要協調：${event.taskTitle}`}
      className={`space-y-2 rounded-card border-2 p-3 ${tone.box}`}
    >
      {red && (
        <TaEmailWarning
          state={event.taEmailStatus ?? "waiting"}
          overdue={Date.parse(event.deadlineAt) <= now.getTime()}
          adopted={"adopted" in event && event.adopted === true}
        />
      )}

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words text-base font-bold">{event.taskTitle}</p>
          <p className="break-words text-xs text-ink-muted">
            {event.milestoneName}・任務負責人 {owners}
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <span
            role="timer"
            aria-live="off"
            className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums text-surface ${tone.chip}`}
          >
            {stage.label}
          </span>
          {!red && <p className={`text-xs ${tone.text}`}>逾時將由 AI 介入</p>}
        </div>
      </div>

      <p className="text-sm">
        {reasonText[event.reason]}。
        {coordinating && (
          <span className="ml-1 text-xs font-medium text-ink-muted">
            {event.coordinatorId && memberNames?.get(event.coordinatorId)
              ? `${memberNames.get(event.coordinatorId)} 主導協調中`
              : "主導協調中"}
          </span>
        )}
      </p>

      {"dispute" in event && event.dispute && <DisputeHistory entries={event.dispute} />}

      <div className="flex gap-2">
        {/* 12/19：查看任務 → 這個任務的回報紀錄 */}
        <Link
          href={reviewHref(pid, "", "view", event.taskId)}
          className="flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-line bg-surface px-4 text-sm font-bold"
        >
          查看任務
        </Link>

        {/* 真實事件連到 B 的事件頁；有人協調後（橘色）直接進協調聊天室。
            demo 的示意事件沒有 eventId，連到事件頁的 mock（紅色加 ?mock=red） */}
        <Link
          href={
            !red && coordinating && channelId
              ? `/p/${encodeURIComponent(pid)}/chat/${encodeURIComponent(channelId)}`
              : eventId
                ? eventHref(pid, eventId)
                : `${eventHref(pid, event.key)}${red ? "?mock=red" : ""}`
          }
          className="flex min-h-10 flex-1 items-center justify-center rounded-lg bg-ink px-2 text-sm font-bold text-surface"
        >
          {toChat && chatNews && (
            <span aria-hidden="true" className="mr-1.5 size-2 flex-none rounded-full bg-danger" />
          )}
          {toChat && chatNews && <span className="sr-only">有新訊息，</span>}
          {red
            ? "查看 AI 提案"
            : coordinating
              ? channelId
                ? "前往協調聊天室"
                : "查看協調"
              : "我來主導協調"}
        </Link>
      </div>
    </article>
  );
}

export function CoordinationSection({
  pid,
  events,
  shiftMinutes = 0,
  memberNames,
}: {
  pid: string;
  events: readonly DisplayCoordinationEvent[];
  /** 時光機快轉的分鐘數（測試專題）；events 的時間要已經加上 */
  shiftMinutes?: number;
  memberNames?: ReadonlyMap<string, string>;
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

      {events.length === 0 && <p className="py-1 text-sm text-ink-muted">目前沒有需要協調的事。</p>}

      {events.map((event) => (
        <CoordinationCard
          key={event.key}
          pid={pid}
          event={event}
          shiftMinutes={shiftMinutes}
          memberNames={memberNames}
        />
      ))}
    </section>
  );
}
