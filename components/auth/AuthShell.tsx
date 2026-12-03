// 登入、註冊、忘記密碼、重設密碼共用外框。owner：B（spec-changes #33）
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/ui";

type LinkTo = { href: string; label: string };

export function AuthShell({
  title,
  back,
  action,
  footer,
  children,
}: {
  title: string;
  back: string;
  /** 右上角的按鈕 */
  action?: LinkTo;
  /** 最下面的「還沒有帳號？註冊」 */
  footer?: { text: string; link: LinkTo };
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="flex min-h-16 items-center justify-between border-b border-line px-5 py-3">
        <Link href={back} aria-label="返回" className="-m-2 p-2 text-2xl leading-none">
          ‹
        </Link>
        {action && (
          <Link href={action.href} className={buttonClass({ variant: "ghost" })}>
            {action.label}
          </Link>
        )}
      </header>
      <div className="flex-1 px-5 py-8">
        <h1 className="mb-5 text-2xl font-bold">{title}</h1>
        {children}
      </div>
      {footer && (
        <p className="px-5 py-6 text-center text-sm text-ink-muted">
          {footer.text}
          <Link href={footer.link.href} className="font-bold text-ink underline">
            {footer.link.label}
          </Link>
        </p>
      )}
    </main>
  );
}
