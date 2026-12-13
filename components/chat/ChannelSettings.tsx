"use client";

// 聊天室設定：靜音（記在這台裝置）、名稱、類型、AI 讀取、成員。owner：B
// 私人聊天室可以新增成員（目前只有 Mock）；改名稱要等 C 的 API，目前只能看。
// AI 讀取：聊天室成員隨時可以開關（D 12/13，PATCH /api/projects/[pid]/channels/[cid]），會在聊天室留一句話。
import { useEffect, useState, type FormEvent } from "react";
import { SectionLabel } from "@/components/nav/labels";
import { PageHeader } from "@/components/nav/PageHeader";
import { Avatar, AvatarList, Banner, Button } from "@/components/ui";
import {
  ADD_MEMBERS_READY,
  addChannelMembers,
  isMuted,
  loadChannelDetail,
  setChannelAllowAi,
  setMuted,
  type ChannelDetail,
} from "./chat-data";

const row =
  "flex items-center justify-between gap-4 border-b border-line px-3 py-3 last:border-b-0";

export function ChannelSettings({ pid, cid }: { pid: string; cid: string }) {
  const [data, setData] = useState<{ channel: ChannelDetail; muted: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  async function toggleAi(allowAi: boolean) {
    if (!data || aiBusy) return;
    setAiBusy(true);
    setError(null);
    try {
      await setChannelAllowAi(pid, cid, allowAi);
      setData((old) => old && { ...old, channel: { ...old.channel, allowAi } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "更新失敗，請稍後再試");
    } finally {
      setAiBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    loadChannelDetail(pid, cid).then(
      (channel) => {
        if (!cancelled) setData({ channel, muted: isMuted(cid) });
      },
      (e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "讀取聊天室失敗");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pid, cid]);

  return (
    <main>
      <PageHeader
        title="聊天室設定"
        back={`/p/${encodeURIComponent(pid)}/chat/${encodeURIComponent(cid)}`}
      />
      <div className="px-5 py-4">
        {error && <Banner tone="danger" title={error} />}
        {!data && !error && (
          <p role="status" className="text-sm text-ink-muted">
            讀取中…
          </p>
        )}
        {data && (
          <>
            <div className="rounded-card border border-line text-sm">
              <label className={`${row} cursor-pointer`}>
                靜音
                <input
                  type="checkbox"
                  className="size-5 accent-brand"
                  checked={data.muted}
                  onChange={(e) => {
                    setMuted(cid, e.target.checked);
                    setData({ ...data, muted: e.target.checked });
                  }}
                />
              </label>
              <label className={`${row} cursor-pointer`}>
                <span>
                  AI 讀取聊天紀錄
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    開啟才能「整理成分工」和 @AI；改了會在聊天室通知大家
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="size-5 flex-none accent-brand"
                  checked={data.channel.allowAi}
                  disabled={aiBusy}
                  onChange={(e) => void toggleAi(e.target.checked)}
                />
              </label>
            </div>
            <SectionLabel>聊天室資訊</SectionLabel>
            <dl className="rounded-card border border-line text-sm">
              <Info label="名稱" value={data.channel.name} />
              <Info label="類型" value={data.channel.isPrivate ? "私人" : "公開"} />
            </dl>
            <SectionLabel>成員（{data.channel.members.length}）</SectionLabel>
            <AvatarList items={data.channel.members.map((member) => ({ member }))} />
            {ADD_MEMBERS_READY && data.channel.outsiders.length > 0 && (
              <AddMembers
                cid={cid}
                people={data.channel.outsiders}
                onAdded={async () => {
                  const channel = await loadChannelDetail(pid, cid);
                  setData((old) => old && { ...old, channel });
                }}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}

function AddMembers({
  cid,
  people,
  onAdded,
}: {
  cid: string;
  people: ChannelDetail["outsiders"];
  onAdded: () => Promise<void>;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy || picked.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await addChannelMembers(cid, picked);
      setPicked([]);
      await onAdded();
    } catch (e) {
      setError(e instanceof Error ? e.message : "新增失敗，請稍後再試");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <SectionLabel>新增成員</SectionLabel>
      {error && <Banner tone="danger" title={error} className="mb-3" />}
      <div className="mb-3 rounded-card border border-line text-sm">
        {people.map((m) => (
          <label
            key={m.id}
            className="flex cursor-pointer items-center gap-2.5 border-b border-line px-3 py-2.5 last:border-b-0"
          >
            <Avatar member={m} size="sm" />
            <span className="min-w-0 flex-1 break-words">{m.displayName}</span>
            <input
              type="checkbox"
              className="size-5 flex-none accent-brand"
              checked={picked.includes(m.id)}
              onChange={(e) =>
                setPicked((old) =>
                  e.target.checked ? [...old, m.id] : old.filter((x) => x !== m.id),
                )
              }
            />
          </label>
        ))}
      </div>
      <Button type="submit" block loading={busy} disabled={picked.length === 0}>
        新增
      </Button>
    </form>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className={row}>
      <dt className="flex-none text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-right break-words">{value}</dd>
    </div>
  );
}
