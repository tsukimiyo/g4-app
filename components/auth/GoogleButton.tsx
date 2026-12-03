"use client";

// Google 登入／註冊（同一個 OAuth 流程）。owner：B（spec-changes #33）
import { useState, useSyncExternalStore } from "react";
import { Banner, Button } from "@/components/ui";
import { afterLoginPath } from "@/lib/auth/next-path";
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

export function GoogleButton({ label, next }: { label: string; next: string }) {
  const inLine = useIsLineBrowser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function signIn() {
    setError(false);
    setBusy(true);
    if (MOCK_MODE) {
      // 假裝登入成功，直接回到原本要去的頁面
      window.location.assign(next);
      return;
    }
    try {
      const callback = new URL("/auth/callback", window.location.origin);
      callback.searchParams.set("next", afterLoginPath(next));
      const { error } = await createClient().auth.signInWithOAuth({
        provider: "google",
        // select_account：每次都讓使用者選帳號，否則 Google 會自動沿用上次登入的帳號
        options: { redirectTo: callback.href, queryParams: { prompt: "select_account" } },
      });
      if (error) throw error;
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <Banner tone="danger" title="無法連到 Google，請稍後再試" />}
      {inLine && (
        <Banner tone="warn" title="LINE 裡不能用 Google 登入">
          點右上角選單，選「用其他瀏覽器開啟」，或直接用 Email 和密碼。
        </Banner>
      )}
      <Button variant="ghost" block loading={busy} disabled={inLine} onClick={signIn}>
        {!busy && (
          <span
            aria-hidden="true"
            className="grid size-5 place-items-center rounded-full border border-current text-[11px] font-bold"
          >
            G
          </span>
        )}
        {label}
      </Button>
      <div className="flex items-center gap-3 py-1 text-xs text-ink-muted" role="separator">
        <span className="h-px flex-1 bg-line" />或<span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
