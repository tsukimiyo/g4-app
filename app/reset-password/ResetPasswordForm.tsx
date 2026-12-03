"use client";

// 重設密碼。owner：B（spec-changes #33）
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { NewPasswordFields } from "@/components/auth/NewPasswordFields";
import { Banner, Button } from "@/components/ui";
import { authMessage, passwordProblem } from "@/lib/auth/messages";
import { afterLoginPath } from "@/lib/auth/next-path";
import { MOCK_MODE } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/client";

export function ResetPasswordForm({ fromProfile }: { fromProfile: boolean }) {
  const done = fromProfile ? "/profile" : "/";
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const problem = passwordProblem(password, confirm);
    setError(problem);
    if (problem) return;
    setBusy(true);
    if (MOCK_MODE) {
      router.push(done);
      return;
    }
    try {
      const { error } = await createClient().auth.updateUser({ password });
      if (error) throw error;
      window.location.assign(afterLoginPath(done));
    } catch (e) {
      setError(authMessage(e, "重設失敗，請稍後再試"));
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={fromProfile ? "更改密碼" : "重設密碼"}
      back={fromProfile ? "/profile" : "/login"}
    >
      <form onSubmit={submit} noValidate>
        {error && <Banner tone="danger" title={error} className="mb-3" />}
        <NewPasswordFields
          label="新密碼"
          password={password}
          confirm={confirm}
          onPassword={setPassword}
          onConfirm={setConfirm}
        />
        <Button type="submit" block loading={busy} className="mt-2">
          確認
        </Button>
      </form>
    </AuthShell>
  );
}
