"use client";

// 登入畫面：Google（主要）＋Email magic link。owner：B（W1）
import { useState, useSyncExternalStore } from "react";
import { Banner, Button, Card, Field, Input, Note } from "@/components/ui";
import { MOCK_MODE } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/client";

const noopSubscribe = () => () => {};

/** LINE 內建瀏覽器：Google 會擋 webview 的 OAuth（disallowed_useragent） */
function useIsLineBrowser() {
  return useSyncExternalStore(
    noopSubscribe,
    () => /\bLine\//i.test(navigator.userAgent),
    () => false,
  );
}

export function LoginForm({ next, authFailed }: { next: string; authFailed: boolean }) {
  const inLine = useIsLineBrowser();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"google" | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const redirectTo = () =>
    `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function signInWithGoogle() {
    setError(null);
    setBusy("google");
    if (MOCK_MODE) {
      // 假裝登入成功，直接回到原本要去的頁面
      window.location.assign(next);
      return;
    }
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider: "google",
        // select_account：每次都讓使用者選帳號，否則 Google 會自動沿用上次登入的帳號
        options: { redirectTo: redirectTo(), queryParams: { prompt: "select_account" } },
      });
      if (error) throw error;
    } catch (e) {
      setError(toMessage(e));
      setBusy(null);
    }
  }

  async function signInWithEmail(ev: React.FormEvent) {
    ev.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("請輸入正確的 Email");
      return;
    }
    setBusy("email");
    if (MOCK_MODE) {
      setSent(true);
      setBusy(null);
      return;
    }
    try {
      const { error } = await createClient().auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: redirectTo() },
      });
      if (error) throw error;
      setSent(true);
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5">
      <header className="space-y-1">
        <h1 className="text-xl font-bold">登入</h1>
        <p className="text-sm text-ink-muted">登入後就能建立或加入小組專題。</p>
      </header>

      {MOCK_MODE && (
        <Banner tone="warn" title="Mock 模式">
          本機沒有 .env.local。按「使用 Google 登入」會直接當作登入成功，回到 {next}。
        </Banner>
      )}
      {authFailed && (
        <Banner tone="danger" title="登入沒有成功">
          請再試一次。若是用 Email 連結登入，要在<b>同一個瀏覽器</b>打開信裡的連結。
        </Banner>
      )}
      {inLine && (
        <Banner tone="warn" title="請改用 Chrome 或 Safari 開啟">
          LINE 內建瀏覽器無法使用 Google 登入。點右上角選單，選「用其他瀏覽器開啟」。
        </Banner>
      )}
      {error && <Banner tone="danger" title={error} />}

      <Card>
        <Button block loading={busy === "google"} disabled={inLine} onClick={signInWithGoogle}>
          使用 Google 登入
        </Button>
      </Card>

      <Card title="或用 Email 登入">
        {sent ? (
          <Banner tone="ok" title="登入連結已寄出">
            請到信箱點連結（記得用同一個瀏覽器開啟）。
          </Banner>
        ) : (
          <form onSubmit={signInWithEmail} className="mt-2">
            <Field label="Email" htmlFor="email">
              <Input
                id="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            <Button type="submit" variant="ghost" block loading={busy === "email"}>
              寄登入連結給我
            </Button>
            <Note>不需要密碼，點信裡的連結就會登入。</Note>
          </form>
        )}
      </Card>
    </main>
  );
}

function toMessage(e: unknown): string {
  return e instanceof Error && e.message ? `登入失敗：${e.message}` : "登入失敗，請稍後再試";
}
