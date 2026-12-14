"use client";

// 事件聊天室裡的事件操作（12/13 組上回饋）。owner：D
// - 結束投票的投票卡出現在訊息之間；橘色由協調人在聊天室發起，紅色在事件頁的方案下面發起（12/15）
// - 紅色事件告訴大家可以 @AI 請 AI 依討論重新提方案；送出 @AI 後伺服器會在聊天室放通知（AI_NOTICES），全組都看得到
// - 訊息之間標出事件的時間點：轉紅色、發起投票、選了哪個方案、結束、寄信（event-room-model.ts）
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { EndVote } from "@/components/events/EndVote";
import { TaEmailWarning } from "@/components/events/TaEmailWarning";
import { actOnEvent, loadEvent } from "@/components/events/event-data";
import { isOpen, permissions } from "@/components/events/event-model";
import { Banner, cx } from "@/components/ui";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { MOCK_MODE } from "@/lib/mock-mode";
import type { Week3EventDetail } from "@/lib/schemas/week3-events";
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
  /** 紅色事件的寄信警告：放在聊天室最上面 */
  warning: ReactNode;
  /** 紅色事件公告裡的一行說明（@AI、已選出方案） */
  notice: string | null;
  panel: ReactNode;
  /** 進行中的結束投票：放在「發起投票」標記（key = end-vote）下面 */
  poll: ReactNode;
  markers: EventMarker[];
  placeholder: string;
} {
  const eid = event?.id ?? null;
  const [detail, setDetail] = useState<Week3EventDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    warning: null,
    notice: null,
    panel: null,
    poll: null,
    markers: [],
    placeholder: "輸入訊息",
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
          ? "@AI 可以重新提方案"
          : "這個聊天室關閉了 AI 讀取，AI 不會讀這裡的討論，也不能 @AI。"
      : !detail.endVote && !can.startEnd && coordinator
        ? `${coordinator} 協調完後，會發起結束投票，過半同意就結束。`
        : !detail.endVote && can.startEnd
          ? "談好了就發起結束投票，過半同意就結束協調。"
          : null;

  const errorBanner = error && <Banner tone="danger" title={error} />;
  const vote = (
    <EndVote
      detail={detail}
      can={can}
      busy={busy}
      onStart={() => void act("start_end", { action: "start_end" })}
      onVote={(choice) => void act(`end-${choice}`, { action: "vote_end", choice })}
    />
  );
  // 投票中的投票卡放在訊息之間（發起投票的標記下面）
  const poll =
    open && detail.endVote ? (
      <li className="mx-auto w-full max-w-[90%] space-y-2">
        {vote}
        {errorBanner}
      </li>
    ) : null;
  // 橘色：協調人在聊天室發起結束投票。紅色沒有這一塊，發起投票的按鈕只在事件頁的方案下面
  const panel =
    !red && open && !detail.endVote && (hint || can.startEnd) ? (
      <div className="space-y-2 border-b border-line bg-warn-soft/40 px-4 py-3">
        {hint && <p className="text-sm text-ink-muted">{hint}</p>}
        {can.startEnd && vote}
        {errorBanner}
      </div>
    ) : null;

  const warning =
    red && open ? (
      <div className="bg-danger-soft px-4 pt-3">
        <TaEmailWarning
          state={!detail.taEmail || detail.taEmail === "ready" ? "waiting" : detail.taEmail}
          overdue={false}
          adopted={e.adoptedProposalId !== null}
        />
      </div>
    ) : null;

  return {
    warning,
    notice: red ? hint : null,
    panel,
    poll,
    markers: eventMarkers(detail, messages, nameOf),
    placeholder: aiReady ? "輸入訊息（@AI 可以請 AI 重新提方案）" : "輸入訊息",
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
