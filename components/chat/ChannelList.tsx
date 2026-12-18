"use client";

// 聊天分頁：聊天室列表與未讀數。owner：B（spec-changes #35）
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { LockIcon, PlusIcon } from "@/components/nav/icons";
import { PageHeader } from "@/components/nav/PageHeader";
import { Banner, Button, cx } from "@/components/ui";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { loadChannels, type ChannelRow as Row } from "./chat-data";

const EMPTY_PREVIEW = "還沒有訊息，來打聲招呼吧！";

export function ChannelList({ pid }: { pid: string }) {
  const base = `/p/${encodeURIComponent(pid)}`;
  const [channels, setChannels] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      loadChannels(pid).then(
        (list) => {
          setChannels(list);
          setError(null);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : "讀取聊天室失敗"),
      ),
    [pid],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  useLiveRefresh(
    [
      { table: "channels", filter: `project_id=eq.${pid}` },
      { table: "channel_members", filter: `project_id=eq.${pid}` },
      { table: "messages", filter: `project_id=eq.${pid}` },
    ],
    reload,
  );

  const active = channels?.filter((c) => !c.archived) ?? [];
  const archived = channels?.filter((c) => c.archived) ?? [];
  const row = (c: Row) => (
    <li key={c.id} className="border-b border-line">
      <Link href={`${base}/chat/${c.id}`} className="flex items-center gap-3 py-3.5">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            {c.isPrivate && (
              <span className="flex-none text-ink-muted">
                <LockIcon />
                <span className="sr-only">私人聊天室</span>
              </span>
            )}
            <span
              className={cx(
                "min-w-0 text-base break-words",
                c.unread > 0 ? "font-bold" : "font-semibold",
              )}
            >
              {c.name}
            </span>
            {c.archived && (
              <span className="flex-none rounded bg-surface-muted px-1.5 text-[11px] text-ink-muted">
                唯讀
              </span>
            )}
          </span>
          <span
            className={cx(
              "mt-0.5 line-clamp-2 text-sm break-words",
              c.unread > 0 ? "text-ink" : "text-ink-muted",
            )}
          >
            {c.latest
              ? `${c.latest.fromMe ? "你" : c.latest.sender}：${c.latest.text}`
              : EMPTY_PREVIEW}
          </span>
        </span>
        {c.unread > 0 && (
          <span className="min-w-5 flex-none rounded-full bg-danger px-1.5 text-center text-[11px] leading-5 font-bold text-white">
            {c.unread > 99 ? "99+" : c.unread}
            <span className="sr-only"> 則未讀</span>
          </span>
        )}
      </Link>
    </li>
  );

  return (
    <main className="flex flex-col">
      <PageHeader title="聊天" back={`${base}/personal`} backLabel="返回個人" />
      {error && (
        <div className="space-y-3 p-5">
          <Banner tone="danger" title={error} />
          <Button variant="ghost" block onClick={() => void reload()}>
            重新整理
          </Button>
        </div>
      )}
      {!channels && !error && (
        <p role="status" className="p-5 text-sm text-ink-muted">
          讀取中…
        </p>
      )}
      {channels?.length === 0 && <p className="p-5 text-sm text-ink-muted">還沒有聊天室。</p>}
      <ul className="px-5">{active.map(row)}</ul>
      {/* 12/19：協調完的事件聊天室收在「封存」底下，預設收起，點進去只能看 */}
      {archived.length > 0 && (
        <details className="group px-5">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-3 text-sm font-bold text-ink-muted [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="transition-transform group-open:rotate-180">
              ▾
            </span>
            封存（{archived.length}）
            <span aria-hidden="true" className="h-px flex-1 bg-line" />
          </summary>
          <ul>{archived.map(row)}</ul>
        </details>
      )}
      <div className="flex-1" />
      <div className="pointer-events-none sticky bottom-14 z-10 flex justify-end p-5">
        <Link
          href={`${base}/chat/new`}
          aria-label="新增聊天室"
          className="pointer-events-auto grid size-12 place-items-center rounded-full bg-brand text-brand-ink shadow-lg"
        >
          <PlusIcon />
        </Link>
      </div>
    </main>
  );
}
