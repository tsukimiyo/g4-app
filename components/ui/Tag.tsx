// 小標籤（膠囊）。owner：B
//   <Tag tone="warn">沒有工作</Tag>
//   <Tag tone="pending">尚未回報</Tag>
import type { ReactNode } from "react";
import { cx } from "./cx";

export type TagTone = "neutral" | "warn" | "danger" | "ok" | "pending";

const tones: Record<TagTone, string> = {
  neutral: "bg-surface-muted text-ink",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  ok: "bg-ok-soft text-ok",
  // 還沒有資料：白底虛線
  pending: "border border-dashed border-line bg-surface font-medium text-ink-muted",
};

export function Tag({
  tone = "neutral",
  children,
  className,
}: {
  tone?: TagTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex flex-none items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
