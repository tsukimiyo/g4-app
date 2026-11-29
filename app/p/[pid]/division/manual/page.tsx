import Link from "next/link";

// owner：A（W1）
// STEP 14：建立手動輸入入口。
// STEP 15：替換為正式手動分工表單。

export default async function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">手動輸入分工</h1>

        <p className="text-sm text-ink-muted">自己輸入任務、負責人和截止日。</p>
      </header>

      <div className="border-t border-line" />

      <section className="space-y-2 rounded-xl border border-dashed border-line bg-surface-muted p-4">
        <p className="text-sm font-semibold">手動分工入口</p>

        <p className="text-sm leading-relaxed text-ink-muted">
          手動分工表單將在 STEP 15 完成。 目前僅供來源頁導覽測試。
        </p>
      </section>

      <Link
        href={`/p/${encodeURIComponent(pid)}/division/import`}
        className="block w-full rounded-xl bg-ink px-4 py-3 text-center text-sm font-semibold text-white"
      >
        返回初始分工
      </Link>
    </main>
  );
}
