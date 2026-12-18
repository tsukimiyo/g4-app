// 提示橫幅：橘（需要處理）、紅（Agent 介入）、綠（完成）。owner：B
//   <Banner tone="warn" title="分工還不完整">冠廷 還沒有分配到工作</Banner>
//   <Banner tone="ok" title="每個人都有分配到工作" />
import type { ReactNode } from "react";
import { cx } from "./cx";

export type BannerTone = "warn" | "danger" | "ok" | "info";

// 12/19 組上決議：不放圖示（⚠、i 等），顏色就能分辨
const tones: Record<BannerTone, { box: string; title: string }> = {
  warn: { box: "border-warn bg-warn-soft", title: "text-warn" },
  danger: { box: "border-danger bg-danger-soft", title: "text-danger" },
  ok: { box: "border-ok bg-ok-soft", title: "text-ok" },
  info: { box: "border-info bg-info-soft", title: "text-info" },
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
        {title}
      </p>
      {children}
    </div>
  );
}
