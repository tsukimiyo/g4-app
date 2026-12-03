"use client";

// 登入：Google 或 Email＋密碼。owner：B（spec-changes #33）
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { Field } from "@/components/nav/labels";
import { Banner, Button, Input } from "@/components/ui";
import { authMessage, isEmail } from "@/lib/auth/messages";
import { afterLoginPath, withNext } from "@/lib/auth/next-path";
import { MOCK_MODE } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/client";

export function LoginForm({ next, authFailed }: { next: string; authFailed: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    if (!isEmail(email) || !password) {
      setError("請輸入 Email 和密碼");
      return;
    }
    setError(null);
    setBusy(true);
    if (MOCK_MODE) {
      window.location.assign(next);
      return;
    }
    try {
      const { error } = await createClient().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      // 整頁重新載入，伺服器才讀得到新的登入 cookie
      window.location.assign(afterLoginPath(next));
    } catch (e) {
      setError(authMessage(e, "登入失敗，請稍後再試"));
      setBusy(false);
    }
  }

  const signup = withNext("/signup", next);
  return (
    <AuthShell
      title="登入"
      back="/"
      action={{ href: signup, label: "註冊" }}
      footer={{ text: "還沒有帳號？", link: { href: signup, label: "註冊" } }}
    >
      {MOCK_MODE && (
        <Banner tone="warn" title="Mock 模式" className="mb-3">
          本機沒有 .env.local，按任何一種登入都會直接當作成功。
        </Banner>
      )}
      {authFailed && <Banner tone="danger" title="登入沒有成功，請再試一次" className="mb-3" />}
      <GoogleButton label="使用 Google 登入" next={next} />
      <form onSubmit={submit} noValidate className="mt-2">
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
        <Field label="密碼" htmlFor="password">
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <p className="mb-4 text-right text-xs">
          <Link href="/forgot-password" className="underline">
            忘記密碼？
          </Link>
        </p>
        <Button type="submit" block loading={busy}>
          登入
        </Button>
      </form>
    </AuthShell>
  );
}
