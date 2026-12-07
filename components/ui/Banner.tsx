// 提示橫幅：橘（需要處理）、紅（Agent 介入）、綠（完成）。owner：B
//   <Banner tone="warn" title="分工還不完整">冠廷 還沒有分配到工作</Banner>
//   <Banner tone="ok" title="每個人都有分配到工作" />
import type { ReactNode } from "react";
import { cx } from "./cx";

export type BannerTone = "warn" | "danger" | "ok" | "info";

const tones: Record<BannerTone, { box: string; title: string; icon: string }> = {
  warn: { box: "border-warn bg-warn-soft", title: "text-warn", icon: "⚠" },
  danger: { box: "border-danger bg-danger-soft", title: "text-danger", icon: "!" },
  ok: { box: "border-ok bg-ok-soft", title: "text-ok", icon: "✓" },
  info: { box: "border-info bg-info-soft", title: "text-info", icon: "i" },
};

export type BannerProps = {
  tone: BannerTone;
  title: ReactNode;
  children?: ReactNode;
  className?: string;
};

export function Banner({ tone, title, children, className }: BannerProps) {
  const t = tones[tone];
  return (
    <div
      role="status"
      className={cx("rounded-card border px-3 py-2.5 text-sm leading-relaxed", t.box, className)}
    >
      <p className={cx("text-[13px] font-bold", t.title, children ? "mb-0.5" : undefined)}>
        <span aria-hidden="true">{t.icon} </span>
        {title}
      </p>
      {children}
    </div>
  );
}
