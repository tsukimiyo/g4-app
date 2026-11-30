"use client";

// 非建立者進到分工頁（全組確認頁除外）時，改顯示等待畫面，不載入分工頁本身。owner：B
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Banner, buttonClass } from "@/components/ui";

export function DivisionGuard({
  pid,
  isOwner,
  ownerName,
  children,
}: {
  pid: string;
  isOwner: boolean;
  ownerName: string | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  // 全組確認、設定自己任務的回報頻率是每個人都要做的事，這兩頁一律放行
  // （A 的確認頁在分工生效後會把每個人導到頻率頁）
  const isEveryonesStep = /\/division\/(confirm|frequency)\/?$/.test(pathname);
  if (isOwner || isEveryonesStep) return children;

  const owner = ownerName ?? "建立專題的人";
  return (
    <main className="mx-auto w-full max-w-[480px] px-4 py-5">
      <Link
        href={`/p/${pid}`}
        className="-ml-1 inline-flex items-center gap-0.5 px-1 py-2 text-sm font-medium text-ink-muted hover:text-ink"
      >
        ‹ 回專題首頁
      </Link>
      <h1 className="mt-1 mb-4 text-xl font-bold">分工</h1>
      <Banner tone="warn" title={`分工由 ${owner} 負責`}>
        為了避免多人同時修改互相蓋掉，只有建立專題的人可以排分工。排好並送出後，回到專題首頁就能「前往確認」；有問題可以在確認頁提出修改。
      </Banner>
      <Link href={`/p/${pid}`} className={`${buttonClass({ block: true })} mt-4`}>
        回專題首頁
      </Link>
    </main>
  );
}
