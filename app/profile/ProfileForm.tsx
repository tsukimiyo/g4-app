"use client";

// 個人資料：姓氏、名字、頭貼顏色 → PUT /api/profile。owner：B（spec-changes #33）
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { NameFields } from "@/components/auth/NameFields";
import { PageHeader } from "@/components/nav/PageHeader";
import { Field } from "@/components/nav/labels";
import { Avatar, Banner, Button, Input, cx } from "@/components/ui";
import { ApiClientError, putJson } from "@/lib/api-client";
import { AVATAR_COLORS } from "@/lib/avatar-colors";
import { joinName, splitName } from "@/lib/person-name";
import { SaveProfileInput } from "@/lib/schemas/week2";

export function ProfileForm({
  next,
  firstTime,
  email,
  hasPassword,
  displayName,
  color: initialColor,
}: {
  next: string;
  firstTime: boolean;
  email: string;
  hasPassword: boolean;
  displayName: string;
  color: string;
}) {
  const router = useRouter();
  const [nameParts, setNameParts] = useState(() => splitName(displayName));
  const name = joinName(nameParts.family, nameParts.given);
  const [color, setColor] = useState(initialColor);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const parsed = SaveProfileInput.safeParse({ displayName: name, avatarColor: color });
    if (!parsed.success || !nameParts.family.trim() || !nameParts.given.trim()) {
      setNameError("請填姓氏和名字（合計 20 字以內）");
      return;
    }
    setNameError(null);
    setError(null);
    setBusy(true);
    try {
      await putJson("/api/profile", parsed.data);
      router.replace(next);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) {
        router.replace("/login?next=/profile");
        return;
      }
      setError(e instanceof Error ? e.message : "儲存失敗，請稍後再試");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col">
      <PageHeader title="個人資料" back={firstTime ? undefined : next} />
      <form id="profile" onSubmit={submit} noValidate className="px-5 pt-5">
        {error && <Banner tone="danger" title={error} className="mb-3" />}
        <div className="mb-4 flex items-center gap-4">
          <Avatar member={{ displayName: name, color }} className="size-16! text-2xl!" />
          <div role="radiogroup" aria-label="頭貼顏色" className="flex flex-wrap gap-2">
            {AVATAR_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={color === c.value}
                aria-label={c.label}
                onClick={() => setColor(c.value)}
                className={cx(
                  "size-8 cursor-pointer rounded-full border-2 border-surface",
                  color === c.value && "outline-2 outline-ink",
                )}
                style={{ backgroundColor: c.value }}
              />
            ))}
          </div>
        </div>
        <NameFields value={nameParts} onChange={setNameParts} error={nameError} />
        <Field label="電子郵件" htmlFor="email">
          <Input id="email" type="email" value={email} disabled readOnly />
        </Field>
        <Field label="登入方式" htmlFor="provider">
          <Input
            id="provider"
            value={hasPassword ? "Email＋密碼" : "Google（不需要密碼）"}
            disabled
            readOnly
          />
        </Field>
      </form>
      {!firstTime && hasPassword && (
        <Link
          href="/reset-password?from=profile"
          className="mx-5 mt-2 flex items-center justify-between rounded-card border border-line px-3 py-4 text-sm"
        >
          更改密碼
          <span aria-hidden="true" className="text-ink-muted">
            ›
          </span>
        </Link>
      )}
      <div className="mt-auto space-y-3 px-5 py-6">
        <Button type="submit" form="profile" block loading={busy}>
          {firstTime ? "完成" : "儲存"}
        </Button>
        {!firstTime && (
          <form action="/auth/signout" method="post">
            <Button type="submit" variant="ghost" block>
              登出
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}
