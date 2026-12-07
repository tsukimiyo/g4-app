"use client";

// 註冊：Google 或 Email＋密碼（不用收驗證信）。owner：B（spec-changes #33）
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { NewPasswordFields } from "@/components/auth/NewPasswordFields";
import { Field } from "@/components/nav/labels";
import { Banner, Button, Input } from "@/components/ui";
import { ALREADY_REGISTERED, authMessage, isEmail, passwordProblem } from "@/lib/auth/messages";
import { afterLoginPath, withNext } from "@/lib/auth/next-path";
import { MOCK_MODE } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/client";

export function SignupForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 這個 Email 已經有帳號：除了錯誤訊息，再給一個「前往登入」
  const [registered, setRegistered] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const problem = isEmail(email) ? passwordProblem(password, confirm) : "請輸入正確的 Email";
    setError(problem);
    setRegistered(false);
    if (problem) return;
    setBusy(true);
    if (MOCK_MODE) {
      // 測重複註冊的畫面：Email 以 taken 開頭就當成已經有帳號
      if (email.trim().toLowerCase().startsWith("taken")) {
        setError(ALREADY_REGISTERED);
        setRegistered(true);
        setBusy(false);
        return;
      }
      window.location.assign(withNext("/profile", next));
      return;
    }
    try {
      const { data, error } = await createClient().auth.signUp({ email: email.trim(), password });
      if (error) throw error;
      // Supabase 開著 Confirm email 時，重複註冊不會回錯誤（避免被拿來試哪些 Email 有帳號），
      // 而是回一個 identities 為空陣列的假使用者、沒有 session。
      if (!data.session && data.user?.identities?.length === 0) {
        setError(ALREADY_REGISTERED);
        setRegistered(true);
        setBusy(false);
        return;
      }
      if (!data.session) {
        // Supabase 還開著 Confirm email 時不會直接登入（setup.md 2-2 要求關掉）
        setError("帳號需要先驗證，請到信箱收驗證信");
        setBusy(false);
        return;
      }
      window.location.assign(afterLoginPath(next));
    } catch (e) {
      const message = authMessage(e, "註冊失敗，請稍後再試");
      setError(message);
      setRegistered(message === ALREADY_REGISTERED);
      setBusy(false);
    }
  }

  const login = withNext("/login", next);
  return (
    <AuthShell
      title="建立帳號"
      back="/"
      action={{ href: login, label: "登入" }}
      footer={{ text: "已經有帳號？", link: { href: login, label: "登入" } }}
    >
      <GoogleButton label="使用 Google 註冊" next={next} />
      <form onSubmit={submit} noValidate className="mt-2">
        {error && (
          <Banner tone="danger" title={error} className="mb-3">
            {registered && (
              <p>
                如果當初是用 Google 註冊，請按上面的 Google 按鈕。
                <Link href={login} className="ml-1 font-bold underline">
                  前往登入
                </Link>
              </p>
            )}
          </Banner>
        )}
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
        <NewPasswordFields
          label="密碼"
          password={password}
          confirm={confirm}
          onPassword={setPassword}
          onConfirm={setConfirm}
        />
        <Button type="submit" block loading={busy} className="mt-2">
          註冊
        </Button>
      </form>
    </AuthShell>
  );
}
