"use client";

import { ImportAiLabel } from "./ImportAiLabel";

import { useEffect, useRef, useState } from "react";
import { Banner, Button, Card } from "@/components/ui";
import type { ImportResult, SpeakerMappingInput } from "@/lib/schemas/api";
import {
  chatMapping,
  importMilestoneChat,
  loadImportChannels,
  prepareMockChatImport,
  type ImportChannel,
} from "./milestone-chat-import";
import { errorMessage } from "./week2-milestone-api";

export function MilestoneChatImport({
  pid,
  mid,
  mock,
  members,
  disabled,
  getToken,
  onExtract,
  onBack,
  onBusy,
  initialChannelId,
}: {
  initialChannelId?: string;
  pid: string;
  mid: string;
  mock: boolean;
  members: { id: string; displayName: string }[];
  disabled: boolean;
  getToken: () => string | null;
  onExtract: (result: ImportResult, mapping: SpeakerMappingInput) => Promise<void>;
  onBack: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const [channels, setChannels] = useState<ImportChannel[] | null>(null);
  const [selected, setSelected] = useState(initialChannelId ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const running = useRef(false);
  useEffect(() => {
    let cancelled = false;
    void loadImportChannels(pid, mock)
      .then((rows) => {
        if (!cancelled) setChannels(rows);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(errorMessage(cause));
          setChannels([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pid, mock, attempt]);
  const blocked = disabled || busy;
  async function extract() {
    if (blocked || running.current || !channels?.some((c) => c.id === selected && c.allowAi))
      return;
    running.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      const token = getToken();
      if (!token) throw new Error("編輯權已失效，請重新進入。");
      const prepared = mock ? prepareMockChatImport(selected, members) : null;
      const result = prepared?.result ?? (await importMilestoneChat(pid, mid, selected, token));
      await onExtract(result, chatMapping(result));
      prepared?.complete();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <div className="flex flex-1 flex-col gap-3">
      <button
        type="button"
        disabled={blocked}
        onClick={onBack}
        className="self-center text-sm font-medium text-ink-muted disabled:opacity-40"
      >
        ← 返回來源選擇
      </button>
      <p className="text-sm text-ink-muted">選擇聊天室，AI 只整理上次成功整理後的新訊息。</p>
      {channels === null ? (
        <p role="status" className="text-sm text-ink-muted">
          正在讀取聊天室…
        </p>
      ) : channels.length === 0 ? (
        <Card>沒有可顯示的聊天室。</Card>
      ) : (
        <div className="space-y-2" role="radiogroup" aria-label="選擇聊天室">
          {channels.map((channel) => (
            <label
              key={channel.id}
              className={`flex items-center gap-3 rounded-lg border p-3 ${selected === channel.id ? "border-ink bg-surface-muted" : "border-line"} ${!channel.allowAi ? "opacity-50" : ""}`}
            >
              <input
                type="radio"
                name="import-channel"
                checked={selected === channel.id}
                disabled={blocked || !channel.allowAi}
                onChange={() => setSelected(channel.id)}
              />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{channel.name}</p>
                <p className="text-xs text-ink-muted">
                  {channel.isPrivate ? "私人聊天室" : "全組聊天室"} ·{" "}
                  {channel.allowAi ? "允許 AI 讀取" : "未開放 AI 讀取"}
                </p>
              </div>
            </label>
          ))}
        </div>
      )}
      {error && (
        <Banner tone="danger" title="無法整理成分工">
          {error}
        </Banner>
      )}
      <Button
        block
        variant="ghost"
        disabled={blocked || channels === null}
        onClick={() => {
          setChannels(null);
          setSelected("");
          setError("");
          setAttempt((n) => n + 1);
        }}
      >
        重新讀取聊天室
      </Button>
      <section className="mt-auto space-y-2 pt-4">
        <ImportAiLabel mock={mock} />
        <Button
          block
          loading={busy}
          disabled={blocked || !channels?.some((c) => c.id === selected && c.allowAi)}
          onClick={() => void extract()}
        >
          {busy ? "正在整理成分工…" : "整理成分工"}
        </Button>
      </section>
    </div>
  );
}
