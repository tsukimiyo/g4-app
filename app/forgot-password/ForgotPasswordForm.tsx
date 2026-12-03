"use client";

// 忘記密碼：寄重設連結。owner：B（spec-changes #33）
import { useState, type FormEvent } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Field } from "@/components/nav/labels";
import { Banner, Button, Input } from "@/components/ui";
import { authMessage, isEmail } from "@/lib/auth/messages";
import { MOCK_MODE } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/client";

export function ForgotPasswordForm({ linkFailed }: { linkFailed: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    if (!isEmail(email)) {
      setError("請輸入正確的 Email");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      if (!MOCK_MODE) {
        const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
        });
        if (error) throw error;
      }
      setSent(true);
    } catch (e) {
      setError(authMessage(e, "寄送失敗，請稍後再試"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="忘記密碼" back="/login">
      {sent ? (
        <Banner tone="ok" title="重設連結已寄出">
          如果這個 Email 有註冊過，幾分鐘內會收到信。請用<b>同一個瀏覽器</b>打開信裡的連結。
        </Banner>
      ) : (
        <form onSubmit={submit} noValidate>
          {linkFailed && !error && (
            <Banner tone="danger" title="重設連結無法使用" className="mb-3">
              連結可能已過期，或不是用申請時的瀏覽器打開。請重新寄一次。
            </Banner>
          )}
          {error && <Banner tone="danger" title={error} className="mb-3" />}
          <Field label="電子郵件" htmlFor="email">
            <Input
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Button type="submit" block loading={busy} className="mt-2">
            寄送重設連結
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
