"use client";

// 「其他」的專題資訊：任何組員都可以改專題名稱與助教 Email（12/14 組上決議）→ PATCH /api/projects/[pid]
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/nav/labels";
import { Banner, Button, Input, Textarea } from "@/components/ui";
import { patchJson } from "@/lib/api-client";
import { MOCK_MODE } from "@/lib/mock-mode";
import { parseEmails } from "@/lib/parse-emails";
import { UpdateProjectInput } from "@/lib/schemas/api";

type Info = { title: string; finalDeadline: string; taEmails: string[] };

export function ProjectInfo({ pid, project }: { pid: string; project: Info }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [emails, setEmails] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Mock 模式沒有後端：只改畫面
  const [mock, setMock] = useState<UpdateProjectInput | null>(null);
  const shown = mock ?? project;

  function open() {
    setTitle(shown.title);
    setEmails(shown.taEmails.join("\n"));
    setError(null);
    setEditing(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const input = UpdateProjectInput.safeParse({ title, taEmails: parseEmails(emails) });
    // 12/19：助教信箱必填（寄期末貢獻表與互評）
    if (input.success && input.data.taEmails.length === 0) {
      setError("請至少填一個助教 Email");
      return;
    }
    if (!input.success) {
      setError(
        input.error.issues.some((i) => i.path[0] === "title")
          ? "請填專題名稱（60 字以內）"
          : "助教 Email 格式不正確（最多 5 個）",
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (MOCK_MODE) setMock(input.data);
      else await patchJson(`/api/projects/${encodeURIComponent(pid)}`, input.data);
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "儲存失敗，請稍後再試");
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <form onSubmit={submit} noValidate className="rounded-card border border-line p-3">
        {error && <Banner tone="danger" title={error} className="mb-3" />}
        <Field label="專題名稱" htmlFor="project-title">
          <Input
            id="project-title"
            maxLength={60}
            value={title}
            disabled={saving}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="助教 Email（最多 5 個）" htmlFor="project-ta-emails">
          <Textarea
            id="project-ta-emails"
            rows={2}
            inputMode="email"
            autoCapitalize="none"
            placeholder="多個用逗號分隔"
            value={emails}
            disabled={saving}
            onChange={(e) => setEmails(e.target.value)}
          />
        </Field>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            block
            disabled={saving}
            onClick={() => setEditing(false)}
          >
            取消
          </Button>
          <Button type="submit" block loading={saving}>
            儲存
          </Button>
        </div>
      </form>
    );
  }

  const info = [
    ["專題名稱", shown.title],
    ["最終截止", project.finalDeadline],
    ["助教 Email", shown.taEmails.join("\n") || "尚未填寫，無法寄送協調通知及貢獻表"],
  ] as const;
  return (
    <>
      <dl className="rounded-card border border-line text-sm">
        {info.map(([label, value]) => (
          <div
            key={label}
            className="flex justify-between gap-4 border-b border-line px-3 py-3 last:border-b-0"
          >
            <dt className="flex-none text-ink-muted">{label}</dt>
            <dd className="min-w-0 text-right break-words whitespace-pre-line">{value}</dd>
          </div>
        ))}
      </dl>
      <Button variant="ghost" block className="mt-2" onClick={open}>
        修改專題名稱與助教 Email
      </Button>
    </>
  );
}
