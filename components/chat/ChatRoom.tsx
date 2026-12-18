"use client";

// 聊天室：傳文字、即時收到（spec-changes #35）、傳檔案（目前只有 Mock）。owner：B
import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { PaperclipIcon, SendIcon, SlidersIcon } from "@/components/nav/icons";
import { PageHeader } from "@/components/nav/PageHeader";
import { Avatar, Banner, Button, inputClass } from "@/components/ui";
import { timeLabel } from "@/lib/format-time";
import { shiftIso, useTimeShift } from "@/components/time-machine/display-time";
import { isAiNotice } from "@/lib/rules/event-rules";
import { projectNow } from "@/components/time-machine/project-clock";
import type { LiveChanges } from "@/lib/hooks/refresh-queue";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { EventNotice } from "./EventNotice";
import {
  FILES_READY,
  MAX_FILE_MB,
  loadChannel,
  loadMessages,
  loadPeople,
  rememberOpened,
  rememberRead,
  sendFile,
  sendMessage,
  type ChatPeople,
  type RoomChannel,
} from "./chat-data";
import { PAGE_SIZE, mergeLatestPage, mergeMessages, type ChatMessage } from "./chat-model";
import { ChatMarkerRow, useChatDraft } from "./ChatDraft";
import { EventMarkerRow, useEventRoom } from "./EventRoom";
import type { EventMarker } from "./event-room-model";
import { useContribReviewRoom } from "@/components/contrib/ContribReviewRoom";

type Log = { messages: ChatMessage[]; hasMore: boolean };

export function ChatRoom({ pid, cid }: { pid: string; cid: string }) {
  // 時光機（D）：測試專題快轉後，訊息時間用專題時間顯示
  const shift = useTimeShift(pid);
  const [room, setRoom] = useState<{ channel: RoomChannel; people: ChatPeople } | null>(null);
  const [{ messages, hasMore }, setLog] = useState<Log>({ messages: [], hasMore: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  // 上次看到的列表高度：高度變了引發的 scroll 不是組員捲的，不能拿來判斷 nearBottom
  const listHeight = useRef(0);
  // 載入更早的訊息前，畫面離底部多遠；載入後還原，才會停在原本看的那一則
  const keepFromBottom = useRef<number | null>(null);

  const applyLatest = useCallback((latest: ChatMessage[]) => {
    setLog((old) => {
      const { messages, replaced } = mergeLatestPage(old.messages, latest);
      const firstLoad = old.messages.length === 0;
      return {
        messages,
        hasMore: firstLoad || replaced ? latest.length >= PAGE_SIZE : old.hasMore,
      };
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadChannel(pid, cid), loadPeople(pid), loadMessages(cid)]).then(
      ([channel, people, latest]) => {
        if (cancelled) return;
        setRoom({ channel, people });
        applyLatest(latest);
      },
      (e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "讀取聊天室失敗");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pid, cid, applyLatest]);

  const refresh = useCallback(
    (changes: LiveChanges) => {
      // 新訊息不用重讀組員；組員有變動（或不確定）才讀
      const membersChanged = changes === null || changes.some((c) => c.table === "members");
      return Promise.all([loadMessages(cid), membersChanged ? loadPeople(pid) : null]).then(
        ([latest, people]) => {
          applyLatest(latest);
          if (people) setRoom((old) => old && { ...old, people });
        },
        () => undefined, // 下一次變動或切回分頁時會再試
      );
    },
    [pid, cid, applyLatest],
  );
  useLiveRefresh(
    [
      { table: "messages", filter: `channel_id=eq.${cid}` },
      { table: "members", filter: `project_id=eq.${pid}` },
    ],
    refresh,
  );

  const lastAt = messages.at(-1)?.createdAt;
  const ready = room !== null;
  useEffect(() => {
    if (ready && lastAt) rememberRead(cid, lastAt);
  }, [cid, lastAt, ready]);
  // 點開過就不再是「新聊天室」（導覽列與個人頁的紅點）
  useEffect(() => {
    if (ready) rememberOpened(cid);
  }, [cid, ready]);

  // 原本就在最底下（或剛傳出去）才捲到底，往上看舊訊息時不打斷
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (keepFromBottom.current !== null) {
      list.scrollTop = list.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    } else if (nearBottom.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages, ready]);

  // 分工草稿展開、收起或多了標記時，列表高度會變：原本在最底下就繼續停在最新訊息
  useEffect(() => {
    const list = listRef.current;
    if (!ready || !list) return;
    const observer = new ResizeObserver(() => {
      listHeight.current = list.clientHeight;
      if (nearBottom.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    for (const child of list.children) observer.observe(child);
    return () => observer.disconnect();
  }, [ready]);

  async function loadMore() {
    const first = messages[0];
    if (!first || loadingMore) return;
    setLoadingMore(true);
    try {
      const older = await loadMessages(cid, first.createdAt);
      const list = listRef.current;
      if (list) keepFromBottom.current = list.scrollHeight - list.scrollTop;
      setLog((old) => ({
        messages: mergeMessages(old.messages, older),
        hasMore: older.length >= PAGE_SIZE,
      }));
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "讀取訊息失敗");
    } finally {
      setLoadingMore(false);
    }
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const message = await sendMessage(pid, cid, content);
      nearBottom.current = true;
      setLog((old) => ({ ...old, messages: mergeMessages(old.messages, [message]) }));
      // 傳送期間又打了新的字就保留
      setText((now) => (now.trim() === content ? "" : now));
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "傳送失敗，請再試一次");
    } finally {
      setSending(false);
    }
  }

  async function upload(file: File) {
    if (sending) return;
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      setSendError(`檔案不能超過 ${MAX_FILE_MB} MB`);
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const message = await sendFile(cid, file);
      nearBottom.current = true;
      setLog((old) => ({ ...old, messages: mergeMessages(old.messages, [message]) }));
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "傳送失敗，請再試一次");
    } finally {
      setSending(false);
    }
  }

  // 「整理成分工草稿」（E，Week 3 聊天室 agent）
  const draft = useChatDraft({
    pid,
    cid,
    channelMilestoneId: room?.channel.milestoneId ?? null,
    messages,
    shift,
  });
  // 事件聊天室：結束投票、@AI 提示、訊息之間的事件標記（D，12/13 組上回饋）
  const eventRoom = useEventRoom({
    pid,
    event: room?.channel.event ?? null,
    people: room?.people ?? null,
    allowAi: room?.channel.allowAi ?? false,
    messages,
  });
  // 期末「貢獻表確認」聊天室：AI 整理與過半確認（D，12/13）；標題列的按鈕換成「更新貢獻表」
  const contrib = useContribReviewRoom({
    pid,
    cid,
    people: room?.people ?? null,
    messageCount: messages.length,
  });
  // 12/19：協調完的事件聊天室封存成唯讀（聊天列表放在「封存」底下）
  const archived = room?.channel.event?.closed ?? false;
  // 比已載入的訊息更早發生的事件標記：還有更早的訊息沒載入時先不顯示（位置會錯）
  const markersAt = (index: number) =>
    eventRoom.markers.filter((m) => m.index === index && (index >= 0 || !hasMore));
  const markerRow = (marker: EventMarker) => (
    <Fragment key={marker.key}>
      <EventMarkerRow marker={marker} />
      {marker.key === "end-vote" && eventRoom.poll}
    </Fragment>
  );

  return (
    <main className="flex h-dvh flex-col">
      <PageHeader
        title={room?.channel.name ?? "聊天室"}
        back={`/p/${encodeURIComponent(pid)}/chat`}
        right={
          room && (
            <>
              {contrib.active === null
                ? null
                : contrib.active
                  ? contrib.button
                  : archived
                    ? null
                    : draft.button}
              <Link
                href={`/p/${encodeURIComponent(pid)}/chat/${encodeURIComponent(cid)}/settings`}
                aria-label="聊天室設定"
                className="-m-2 p-2"
              >
                <SlidersIcon />
              </Link>
            </>
          )
        }
      />
      {loadError ? (
        <div className="p-5">
          <Banner tone="danger" title={loadError} />
        </div>
      ) : !room ? (
        <p role="status" className="p-5 text-sm text-ink-muted">
          讀取中…
        </p>
      ) : (
        <>
          {eventRoom.warning}
          {room.channel.event && (
            <EventNotice pid={pid} event={room.channel.event} hint={eventRoom.notice} />
          )}
          {eventRoom.panel}
          {contrib.panel}
          {draft.area}
          <div
            ref={listRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.clientHeight !== listHeight.current) return;
              nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
            className="flex-1 overflow-y-auto px-4 py-4"
          >
            {hasMore && (
              <div className="mb-3 text-center">
                <Button variant="ghost" size="sm" loading={loadingMore} onClick={loadMore}>
                  載入更早的訊息
                </Button>
              </div>
            )}
            {messages.length === 0 && (
              <p className="text-center text-sm text-ink-muted">還沒有訊息，先打聲招呼吧。</p>
            )}
            <ol aria-live="polite" className="space-y-3">
              {markersAt(-1).map(markerRow)}
              {messages.map((m, i) => (
                <Fragment key={m.id}>
                  {isAiNotice(m.content) ? (
                    <EventMarkerRow
                      marker={{ key: m.id, index: i, tone: "info", text: m.content.slice(1, -1) }}
                    />
                  ) : (
                    <MessageRow message={m} people={room.people} shiftMinutes={shift} />
                  )}
                  {markersAt(i).map(markerRow)}
                  {draft.markers
                    .filter((marker) => marker.index === i)
                    .map((marker) => (
                      <ChatMarkerRow key={marker.tone} marker={marker} />
                    ))}
                </Fragment>
              ))}
            </ol>
          </div>
          {sendError && <Banner tone="danger" title={sendError} className="mx-4 mb-2" />}
          {archived ? (
            <p className="border-t border-line px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-center text-sm text-ink-muted">
              協調已結束，這個聊天室已封存，只能查看。
            </p>
          ) : (
            <form
              onSubmit={submit}
              className="flex items-center gap-2 border-t border-line px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
            >
              {FILES_READY && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = ""; // 同一個檔案可以再選一次
                      if (file) void upload(file);
                    }}
                  />
                  <button
                    type="button"
                    aria-label="傳送檔案"
                    disabled={sending}
                    onClick={() => fileRef.current?.click()}
                    className="grid size-10 flex-none cursor-pointer place-items-center rounded-full border border-line disabled:cursor-default disabled:opacity-45"
                  >
                    <PaperclipIcon />
                  </button>
                </>
              )}
              <input
                aria-label="訊息"
                placeholder={eventRoom.placeholder}
                autoComplete="off"
                enterKeyHint="send"
                maxLength={4000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className={`${inputClass} min-w-0 flex-1`}
              />
              <button
                type="submit"
                aria-label="傳送"
                disabled={sending || !text.trim()}
                className="grid size-10 flex-none cursor-pointer place-items-center rounded-full bg-brand text-brand-ink disabled:cursor-default disabled:opacity-45"
              >
                <SendIcon />
              </button>
            </form>
          )}
        </>
      )}
    </main>
  );
}

function MessageRow({
  message,
  people,
  shiftMinutes,
}: {
  message: ChatMessage;
  people: ChatPeople;
  shiftMinutes: number;
}) {
  const bubble = "w-fit max-w-full rounded-2xl px-3 py-2 text-sm break-words whitespace-pre-wrap";
  const body = message.file ? (
    <a href={message.file.url} download={message.file.name} className="flex gap-2 underline">
      <span className="flex-none">
        <PaperclipIcon />
      </span>
      <span className="min-w-0 break-all">{message.file.name}</span>
    </a>
  ) : (
    message.content
  );
  const time = (
    <time dateTime={message.createdAt} className="text-[11px] text-ink-muted">
      {timeLabel(shiftIso(message.createdAt, shiftMinutes), projectNow(shiftMinutes))}
    </time>
  );
  if (message.senderId === people.me.id) {
    return (
      <li className="ml-auto flex max-w-[80%] flex-col items-end gap-1">
        {time}
        <p className={`${bubble} bg-brand text-brand-ink`}>{body}</p>
      </li>
    );
  }
  const sender = people.members.find((m) => m.id === message.senderId);
  return (
    <li className="flex max-w-[85%] items-start gap-2">
      {sender && <Avatar member={sender} />}
      <div className="min-w-0 space-y-1">
        <p className="text-[11px] text-ink-muted">
          {sender?.displayName ?? "未知組員"}・{time}
        </p>
        <p className={`${bubble} border border-line bg-surface`}>{body}</p>
      </div>
    </li>
  );
}
