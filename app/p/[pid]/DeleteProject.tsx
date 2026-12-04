"use client";

// 專題首頁最下方的「刪除專題」：只有建立者看得到（HomeView 判斷），要輸入專題名稱才能刪。
// owner：D（經全組同意代寫，放在 B 的首頁）｜API：DELETE /api/projects/[pid]
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { MOCK_MODE } from "@/lib/mock-mode";

export function DeleteProject({ pid, title }: { pid: string; title: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const matches = typed.trim() === title.trim();

  async function handleDelete() {
    if (!matches || deleting) return;
    setDeleting(true);
    setError("");
    try {
      if (!MOCK_MODE) {
        const res = await fetch(`/api/projects/${encodeURIComponent(pid)}`, { method: "DELETE" });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          throw new Error(body?.error?.message ?? "刪除失敗，請稍後再試");
        }
      }
      router.replace("/projects");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof TypeError
          ? "網路連線失敗，請檢查網路後再試"
          : err instanceof Error
            ? err.message
            : "刪除失敗，請稍後再試",
      );
      setDeleting(false);
    }
  }

  if (!open) {
    return (
      <div className="mt-10 border-t border-line pt-4 text-center">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="cursor-pointer text-xs text-danger underline underline-offset-2"
        >
          刪除專題
        </button>
      </div>
    );
  }

  return (
    <div className="mt-10 rounded-lg border border-danger bg-danger-soft p-4">
      <p className="mb-1 text-sm font-bold text-danger">刪除專題</p>
      <p className="mb-3 text-xs leading-normal text-ink">
        組員、分工、任務和所有紀錄都會一起刪除，<strong>無法復原</strong>。
        確定要刪除的話，請輸入專題名稱「{title}」。
      </p>
      <Field label="專題名稱" htmlFor="delete-confirm" error={error || undefined}>
        <Input
          id="delete-confirm"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          disabled={deleting}
        />
      </Field>
      <div className="flex gap-2">
        <Button
          variant="ghost"
          block
          disabled={deleting}
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError("");
          }}
        >
          取消
        </Button>
        <Button variant="danger" block disabled={!matches || deleting} onClick={handleDelete}>
          {deleting ? "刪除中…" : "永久刪除"}
        </Button>
      </div>
    </div>
  );
}
