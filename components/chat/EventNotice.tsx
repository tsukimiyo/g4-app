"use client";

// 事件聊天室最上面的公告：原因與倒數，點進事件頁看協調與投票（哪個任務看聊天室名稱，12/14 組上決議）。owner：B（spec-changes #44）
import Link from "next/link";
import { useEffect, useState } from "react";
import { countdown, reasonText } from "@/components/events/event-model";
import { cx } from "@/components/ui";
import type { ChannelEvent } from "./chat-data";

export function EventNotice({
  pid,
  event,
  hint,
}: {
  pid: string;
  event: ChannelEvent;
  /** 連結左邊的一行說明，例如「@AI 可以重新提方案」 */
  hint?: string | null;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const red = event.severity === "red";
  const left = event.closed ? null : countdown(event.expiresAt, now);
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
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-bold break-words">{reasonText(event.reason)}</p>
        <span className="flex-none text-sm leading-6 font-bold whitespace-nowrap">
          {event.closed ? (red ? "事件已結束" : "協調已結束") : (left ?? "已到期")}
        </span>
      </div>
      <div className="mt-1 flex items-end justify-between gap-3 text-sm">
        <span className="min-w-0 break-words">{hint}</span>
        <span className="flex-none font-bold underline">
          {event.closed ? "看事件 ›" : red ? "看提案與投票 ›" : "看協調與投票 ›"}
        </span>
      </div>
    </Link>
  );
}
