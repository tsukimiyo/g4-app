// 底部導覽列（專題外、專題內共用）。owner：B
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";

export type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  active: boolean;
  /** 未讀數，0 不顯示 */
  badge?: number;
  /** 給螢幕閱讀器：數字後面接的文字 */
  badgeText?: string;
};

export function BottomNav({ label, items }: { label: string; items: NavItem[] }) {
  return (
    <nav
      aria-label={label}
      className="sticky bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex">
        {items.map((item) => (
          <li key={item.href} className="flex-1">
            <Link
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={cx(
                "flex flex-col items-center gap-0.5 py-2 text-[11px]",
                item.active ? "font-bold text-ink" : "text-ink-muted",
              )}
            >
              <span className="relative">
                {item.icon}
                {!!item.badge && (
                  <span className="absolute -top-1.5 left-3 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 font-bold text-white">
                    <span aria-hidden="true">{item.badge > 99 ? "99+" : item.badge}</span>
                    <span className="sr-only">
                      {item.badge} {item.badgeText ?? "則未讀"}
                    </span>
                  </span>
                )}
              </span>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
