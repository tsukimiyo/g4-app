"use client";

// 新增聊天室：公開（全組自動加入）或私人（選成員）。owner：B（spec-changes #35）
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/nav/PageHeader";
import { Field } from "@/components/nav/labels";
import { Avatar, Banner, Button, Input } from "@/components/ui";
import { CreateChannelInput } from "@/lib/schemas/week2-chat";
import { createChannel, loadPeople, type ChatPeople } from "./chat-data";

const checkbox = "size-4 flex-none accent-brand";

export function NewChannelForm({ pid }: { pid: string }) {
  const router = useRouter();
  const base = `/p/${encodeURIComponent(pid)}/chat`;
  const [people, setPeople] = useState<ChatPeople | null>(null);
  const [name, setName] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [allowAi, setAllowAi] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadPeople(pid).then(
      (p) => {
        if (!cancelled) setPeople(p);
      },
      (e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "讀取組員失敗");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pid]);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const parsed = CreateChannelInput.safeParse({
      name,
      isPrivate,
      memberIds: isPrivate ? picked : [],
      allowAi,
    });
    if (!parsed.success) {
      setNameError("請填聊天室名稱（100 字以內）");
      return;
    }
    setNameError(null);
    setError(null);
    setBusy(true);
    try {
      const channel = await createChannel(pid, parsed.data);
      router.replace(`${base}/${channel.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "建立失敗，請稍後再試");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col">
      <PageHeader title="新增聊天室" back={base} />
      <form onSubmit={submit} noValidate className="flex flex-1 flex-col px-5 pt-5 pb-6">
        {error && <Banner tone="danger" title={error} className="mb-3" />}
        <Field label="聊天室名稱" htmlFor="channel-name" error={nameError}>
          <Input
            id="channel-name"
            value={name}
            maxLength={100}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
            aria-invalid={!!nameError}
          />
        </Field>

        <label className="flex items-center gap-2.5 border-b border-line py-3 text-sm">
          <input
            type="checkbox"
            className={checkbox}
            checked={isPrivate}
            onChange={(e) => setIsPrivate(e.target.checked)}
          />
          私人聊天室
        </label>
        {isPrivate && (
          <div
            role="group"
            aria-labelledby="channel-members"
            className="border-b border-line py-3 pl-6"
          >
            <p id="channel-members" className="mb-1 text-sm text-ink-muted">
              誰可以進來
            </p>
            {!people && !error && <p className="text-sm text-ink-muted">讀取中…</p>}
            {people?.members.map((m) => {
              const isMe = m.id === people.me.id;
              return (
                <label key={m.id} className="flex items-center gap-2.5 py-1.5 text-sm">
                  <input
                    type="checkbox"
                    className={checkbox}
                    checked={isMe || picked.includes(m.id)}
                    disabled={isMe}
                    onChange={(e) =>
                      setPicked((old) =>
                        e.target.checked ? [...old, m.id] : old.filter((x) => x !== m.id),
                      )
                    }
                  />
                  <Avatar member={m} size="sm" />
                  {m.displayName}
                  {isMe && "（我）"}
                </label>
              );
            })}
          </div>
        )}

        <label className="flex items-center gap-2.5 border-b border-line py-3 text-sm">
          <input
            type="checkbox"
            className={checkbox}
            checked={allowAi}
            onChange={(e) => setAllowAi(e.target.checked)}
          />
          讓 AI 讀取聊天紀錄
        </label>

        <div className="mt-auto pt-6">
          <Button type="submit" block loading={busy}>
            建立
          </Button>
        </div>
      </form>
    </main>
  );
}
