"use client";

// 邀請組員：顯示邀請連結（沒有未過期的就產生一個）、複製／分享、已加入的人。owner：B（W1）
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SectionLabel } from "@/components/nav/labels";
import { AvatarList, Banner, Button, Card, Input, Note, buttonClass } from "@/components/ui";
import { postJson } from "@/lib/api-client";
import { MOCK_MODE, mockMembers } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/client";

type Joined = { id: string; displayName: string; color: string };

const noopSubscribe = () => () => {};

/** 伺服器端一律 false，瀏覽器再依 navigator.share 決定，避免 hydration 不一致 */
function useCanShare() {
  return useSyncExternalStore(
    noopSubscribe,
    () => typeof navigator.share === "function",
    () => false,
  );
}

export function InvitePanel({ pid, fromNew = false }: { pid: string; fromNew?: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const [members, setMembers] = useState<Joined[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const started = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadMembers = useCallback(async () => {
    if (MOCK_MODE) {
      // 假裝目前有 2 個人加入
      setMembers(mockMembers.slice(0, 2));
      setTotal(mockMembers.length);
      return;
    }
    const db = createClient();
    const [m, p] = await Promise.all([
      db.from("members").select("id, display_name, color").eq("project_id", pid).order("joined_at"),
      db.from("projects").select("member_count").eq("id", pid).maybeSingle(),
    ]);
    if (m.data) {
      setMembers(m.data.map((r) => ({ id: r.id, displayName: r.display_name, color: r.color })));
    }
    if (p.data) setTotal(p.data.member_count);
  }, [pid]);

  useEffect(() => {
    // dev 模式的 StrictMode 會讓 effect 跑兩次，用 ref 避免重複 POST
    if (started.current) return;
    started.current = true;
    const toLink = (code: string) => `${window.location.origin}/join/${code}?openExternalBrowser=1`;
    (async () => {
      try {
        let existing: string | undefined;
        if (!MOCK_MODE) {
          const db = createClient();
          const { data, error: readError } = await db
            .from("invites")
            .select("code")
            .eq("project_id", pid)
            .gt("expires_at", new Date().toISOString())
            .order("expires_at", { ascending: false })
            .limit(1);
          if (readError) throw readError;
          existing = data?.[0]?.code;
        }
        if (existing) {
          setLink(toLink(existing));
        } else {
          const created = await postJson<{ code: string }>(`/api/projects/${pid}/invites`);
          setLink(toLink(created.code));
        }
        await loadMembers();
      } catch (e) {
        setError(e instanceof Error ? e.message : "無法取得邀請連結");
      }
    })();
  }, [pid, loadMembers]);

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setNotice("已複製連結");
    } catch {
      // navigator.clipboard 只能在 https 或 localhost 使用：改選取文字讓使用者自己複製
      const el = inputRef.current;
      el?.focus();
      el?.select();
      const ok = document.execCommand("copy");
      setNotice(ok ? "已複製連結" : "請長按連結選取後複製");
    }
  }

  async function share() {
    if (!link) return;
    try {
      await navigator.share({ title: "加入我們的專題小組", url: link });
    } catch {
      // 使用者取消分享，不用處理
    }
  }

  const canShare = useCanShare();

  return (
    <main className="mx-auto w-full max-w-[480px] px-4 py-5">
      <Link
        href={fromNew ? "/projects" : `/p/${pid}/other`}
        className="-ml-1 inline-flex items-center gap-0.5 px-1 py-2 text-sm font-medium text-ink-muted hover:text-ink"
      >
        {fromNew ? "‹ 專題一覽" : "‹ 其他"}
      </Link>
      <h1 className="mt-1 mb-4 text-xl font-bold">邀請組員</h1>

      {error && <Banner tone="danger" title={error} className="mb-3" />}

      <Card title="邀請連結">
        <Input
          ref={inputRef}
          readOnly
          value={link ?? "產生中…"}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="邀請連結"
          className="mt-2"
        />
        <div className="mt-2 flex gap-2">
          <Button block disabled={!link} onClick={copy}>
            複製連結
          </Button>
          {canShare && (
            <Button variant="ghost" block disabled={!link} onClick={share}>
              分享
            </Button>
          )}
        </div>
        {notice === "已複製連結" ? (
          <p role="status" className="mt-2 text-sm font-semibold text-ok">
            ✓ {notice}
          </p>
        ) : (
          notice && <Note>{notice}</Note>
        )}
      </Card>

      <SectionLabel>已加入{total !== null ? `（${members.length} / ${total}）` : ""}</SectionLabel>
      <Card>
        {members.length === 0 ? (
          <Note className="mt-0">{error ? "無法載入組員" : "載入中…"}</Note>
        ) : (
          <AvatarList items={members.map((m) => ({ member: m }))} />
        )}
      </Card>
      <Button variant="ghost" size="sm" className="mt-2" onClick={loadMembers}>
        重新整理
      </Button>

      <Link href={`/p/${pid}/personal`} className={`${buttonClass({ block: true })} mt-6`}>
        進入專題
      </Link>
    </main>
  );
}
