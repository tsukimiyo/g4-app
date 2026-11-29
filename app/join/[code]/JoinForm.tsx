"use client";

// 加入專題：填顯示名稱 → POST /api/join/[code] → 導到 /p/[pid]。owner：B（W1）
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Banner, Button, Field, Input, buttonClass } from "@/components/ui";
import { ApiClientError, postJson } from "@/lib/api-client";
import { JoinInput } from "@/lib/schemas/api";

export function JoinForm({ code }: { code: string }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    setError(null);
    const parsed = JoinInput.safeParse({ displayName: displayName.trim() });
    if (!parsed.success) {
      setFieldError("請填顯示名稱（20 字以內）");
      return;
    }
    setFieldError(null);
    setBusy(true);
    try {
      const { projectId } = await postJson<{ projectId: string }>(
        `/api/join/${encodeURIComponent(code)}`,
        parsed.data,
      );
      router.push(`/p/${projectId}`);
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) {
        router.push(`/login?next=${encodeURIComponent(`/join/${code}`)}`);
        return;
      }
      setError({
        code: e instanceof ApiClientError ? e.code : "UNKNOWN",
        message: e instanceof Error ? e.message : "加入失敗，請稍後再試",
      });
      setBusy(false);
    }
  }

  const fatal = error?.code === "INVITE_INVALID" || error?.code === "PROJECT_FULL";

  return (
    <main className="mx-auto w-full max-w-[480px] px-4 py-5">
      <Link
        href="/"
        className="-ml-1 inline-flex items-center gap-0.5 px-1 py-2 text-sm font-medium text-ink-muted hover:text-ink"
      >
        ‹ 我的專題
      </Link>
      <h1 className="mt-1 mb-1 text-xl font-bold">加入專題</h1>
      <p className="mb-4 text-sm text-ink-muted">邀請碼：{code}</p>

      {error && (
        <Banner tone={fatal ? "warn" : "danger"} title={error.message} className="mb-3">
          {error.code === "INVITE_INVALID" && <p>請向邀請你的組員要一個新的連結。</p>}
          {error.code === "PROJECT_FULL" && <p>請確認小組人數，或請建立者調整。</p>}
        </Banner>
      )}

      {fatal ? (
        <Link href="/" className={buttonClass({ variant: "ghost", block: true })}>
          回首頁
        </Link>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <Field
            label="你的顯示名稱"
            htmlFor="displayName"
            hint="組員會看到這個名字，建議用大家認得的名字。"
            error={fieldError}
          >
            <Input
              id="displayName"
              autoComplete="nickname"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              aria-invalid={!!fieldError}
            />
          </Field>
          <Button type="submit" block loading={busy} className="mt-2">
            加入
          </Button>
        </form>
      )}
    </main>
  );
}
