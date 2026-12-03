// 頁面最上方的標題列：返回、標題、右側內容。樣式與 A 的 Milestone 頁一致。owner：B
import Link from "next/link";
import type { ReactNode } from "react";

export function PageHeader({
  title,
  back,
  backLabel = "返回",
  right,
}: {
  title: ReactNode;
  /** 沒給就不顯示返回 */
  back?: string;
  backLabel?: string;
  right?: ReactNode;
}) {
  return (
    <header className="flex items-center gap-4 border-b border-line px-5 py-4">
      {back && (
        <Link href={back} aria-label={backLabel} className="-m-2 p-2 text-2xl leading-none">
          ‹
        </Link>
      )}
      <h1 className="min-w-0 flex-1 break-words text-xl font-bold">{title}</h1>
      {right}
    </header>
  );
}
