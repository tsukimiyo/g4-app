"use client";

// 事件聊天室最上面的公告：什麼事件、原因、倒數，點進事件頁看協調與投票。owner：B（spec-changes #44）
import Link from "next/link";
import { useEffect, useState } from "react";
import { countdown, deadlineLabel } from "@/components/events/event-model";
import { cx } from "@/components/ui";
import type { ChannelEvent } from "./chat-data";

export function EventNotice({ pid, event }: { pid: string; event: ChannelEvent }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const red = event.severity === "red";
  const left = event.closed ? null : countdown(event.expiresAt, now);
  const kind = event.type === "help" ? "求助" : "需要協調";
  return (
    <Link
      href={`/p/${encodeURIComponent(pid)}/events/${encodeURIComponent(event.id)}`}
      className={cx(
        "block border-b-2 px-4 py-3",
        event.closed
          ? "border-ok bg-ok-soft"
          : red
            ? "border-danger bg-danger-soft"
            : "border-warn bg-warn-soft",
      )}
    >
      <p
        className={cx(
          "text-xs font-bold",
          event.closed ? "text-ok" : red ? "text-danger" : "text-warn",
        )}
      >
        📢 {event.closed ? "協調已結束" : `${kind}・${red ? "紅色事件" : "橘色事件"}`}
      </p>
      <p className="mt-0.5 font-bold break-words">{event.taskTitle ?? "任務"}</p>
      <p className="text-sm break-words">{event.reason}</p>
      <div className="mt-1 flex items-center justify-between gap-2 text-sm">
        <span>
          {left && (
            <>
              <span className="font-bold">{left}</span>
              <span className="text-ink-muted">・{deadlineLabel(event)}</span>
            </>
          )}
        </span>
        <span className="font-bold whitespace-nowrap underline">
          {event.closed ? "看事件 ›" : red ? "看方案與投票 ›" : "看協調與投票 ›"}
        </span>
      </div>
    </Link>
  );
}
