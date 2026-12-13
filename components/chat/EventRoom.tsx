"use client";

// 事件聊天室裡的事件操作（12/13 組上回饋）。owner：D
// - 結束投票直接在聊天室裡發起、投票（不用再點進事件頁）
// - 紅色事件告訴大家可以 @AI 請 AI 依討論重新提方案；送出 @AI 後顯示「AI 正在重新提方案」
// - 訊息之間標出事件的時間點：轉紅色、發起投票、選了哪個方案、結束、寄信（event-room-model.ts）
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { EndVote } from "@/components/events/EndVote";
import { actOnEvent, loadEvent } from "@/components/events/event-data";
import { isOpen, permissions } from "@/components/events/event-model";
import { Banner, cx } from "@/components/ui";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { MOCK_MODE } from "@/lib/mock-mode";
import type { Week3EventDetail } from "@/lib/schemas/week3-events";
import { agentMention } from "@/lib/rules/event-rules";
import type { ChatPeople, ChannelEvent } from "./chat-data";
import { eventMarkers, type EventMarker } from "./event-room-model";

export function useEventRoom({
  pid,
  event,
  people,
  allowAi,
  messages,
}: {
  pid: string;
  event: ChannelEvent | null;
  people: ChatPeople | null;
  allowAi: boolean;
  messages: readonly { createdAt: string }[];
}): {
  panel: ReactNode;
  markers: EventMarker[];
  placeholder: string;
  /** 送出訊息後呼叫：@AI 開頭就顯示「AI 正在重新提方案」，直到新的一版方案出來 */
  onSent: (content: string) => void;
} {
  const eid = event?.id ?? null;
  const [detail, setDetail] = useState<Week3EventDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waitingVersion, setWaitingVersion] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const reload = useCallback(() => {
    if (!eid) return;
    return loadEvent(pid, eid).then(
      (page) => setDetail(page.detail),
      () => undefined, // 讀不到就不顯示操作；上方的公告還在，點進去看事件頁
    );
  }, [pid, eid]);
  useEffect(() => void reload(), [reload]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useLiveRefresh(
    eid
      ? [
          { table: "events", filter: `id=eq.${eid}` },
          { table: "event_votes", filter: `event_id=eq.${eid}` },
        ]
      : [],
    reload,
    { enabled: !MOCK_MODE && eid !== null },
  );

  const version = detail?.event.proposalVersion ?? null;
  const waiting = waitingVersion !== null && version === waitingVersion;

  async function act(key: string, action: Parameters<typeof actOnEvent>[2]) {
    if (!eid) return;
    setBusy(key);
    setError(null);
    try {
      setDetail(await actOnEvent(pid, eid, action));
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失敗，請再試一次");
      reload();
    } finally {
      setBusy(null);
    }
  }

  const empty = {
    panel: null,
    markers: [],
    placeholder: "輸入訊息",
    onSent: () => undefined,
  };
  if (!event || !detail || !people) return empty;

  const e = detail.event;
  const open = isOpen(e, now);
  const red = e.severity === "red";
  const can = permissions(detail, people.me.id, now);
  const nameOf = (id: string) =>
    id === people.me.id ? "我" : (people.members.find((m) => m.id === id)?.displayName ?? "組員");
  const aiReady = open && red && e.adoptedProposalId === null && allowAi;
  const coordinator = e.coordinatorId ? nameOf(e.coordinatorId) : null;

  const hint = !open
    ? null
    : red
      ? e.adoptedProposalId
        ? "已選出方案，等分工草稿送出後事件就結束。"
        : allowAi
          ? "想請 AI 依大家的討論重新提方案？傳一則 @AI 開頭的訊息，例如「@AI 說明文字改給柏翰」。舊的票會清空。"
          : "這個聊天室關閉了 AI 讀取，AI 不會讀這裡的討論，也不能 @AI。"
      : !detail.endVote && !can.startEnd && coordinator
        ? `${coordinator} 協調完後，會在這裡發起結束投票，過半同意就結束。`
        : !detail.endVote && can.startEnd
          ? "談好了就發起結束投票，過半同意就結束協調。"
          : null;

  const showVote = open && (can.startEnd || detail.endVote !== null);
  const panel =
    hint || showVote || waiting || error ? (
      <div
        className={cx(
          "space-y-2 border-b border-line px-4 py-3",
          red ? "bg-danger-soft/40" : "bg-warn-soft/40",
        )}
      >
        {waiting && (
          <p role="status" className="rounded-lg bg-info-soft px-3 py-2 text-sm text-info">
            AI 正在依大家的討論重新提方案，好了會更新在「看方案與投票」。
          </p>
        )}
        {hint && <p className="text-sm text-ink-muted">{hint}</p>}
        {red && open && e.aiProposals.length > 0 && !e.adoptedProposalId && (
          <Link
            href={`/p/${encodeURIComponent(pid)}/events/${encodeURIComponent(e.id)}`}
            className="block text-sm font-bold underline"
          >
            看 AI 方案並投票（{detail.proposalVote.needed} 人選同一個就採用）›
          </Link>
        )}
        {showVote && (
          <EndVote
            detail={detail}
            can={can}
            busy={busy}
            onStart={() => void act("start_end", { action: "start_end" })}
            onVote={(choice) => void act(`end-${choice}`, { action: "vote_end", choice })}
          />
        )}
        {error && <Banner tone="danger" title={error} />}
      </div>
    ) : null;

  return {
    panel,
    markers: eventMarkers(detail, messages, nameOf),
    placeholder: aiReady ? "輸入訊息（@AI 可以請 AI 重新提方案）" : "輸入訊息",
    onSent: (content) => {
      if (aiReady && agentMention(content) !== null && version !== null) setWaitingVersion(version);
    },
  };
}

/** 訊息之間的事件標記 */
export function EventMarkerRow({ marker }: { marker: EventMarker }) {
  return (
    <li
      className={cx(
        "mx-auto max-w-[90%] rounded-xl px-3 py-2 text-center text-xs leading-relaxed",
        marker.tone === "ok"
          ? "bg-ok-soft"
          : marker.tone === "danger"
            ? "bg-danger-soft"
            : "bg-info-soft",
      )}
    >
      📢 {marker.text}
    </li>
  );
}
