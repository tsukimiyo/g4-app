// 小段文字。owner：B
//   <SectionLabel>每個人都有工作嗎？</SectionLabel>   區塊小標（灰色 12px）
//   <Note>截止日可以直接點來改。</Note>                 補充說明
import type { ReactNode } from "react";
import { cx } from "./cx";

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cx("mx-0.5 mt-4 mb-1.5 text-xs text-ink-muted", className)}>{children}</h2>;
}

export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cx("mt-1.5 text-xs leading-normal text-ink-muted", className)}>{children}</p>
  );
}
