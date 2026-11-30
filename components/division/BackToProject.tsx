"use client";

// 分工各頁最上方的「‹ 回專題首頁」，樣式與 B 的邀請頁、首頁相同。
// canLeave 回傳 false 時不離開（各頁用來提醒「尚未儲存」）。owner：A（經全組同意由 D 代寫）
import Link from "next/link";

export function BackToProject({
  pid,
  canLeave,
  disabled = false,
}: {
  pid: string;
  canLeave?: () => boolean;
  disabled?: boolean;
}) {
  return (
    <Link
      href={`/p/${encodeURIComponent(pid)}`}
      aria-disabled={disabled}
      onClick={(event) => {
        if (disabled || (canLeave && !canLeave())) event.preventDefault();
      }}
      className={`-ml-1 inline-flex items-center gap-0.5 px-1 py-2 text-sm font-medium text-ink-muted hover:text-ink ${disabled ? "opacity-40" : ""}`}
    >
      ‹ 回專題首頁
    </Link>
  );
}
