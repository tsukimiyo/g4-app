// 登入前首頁。owner：B（W2）
import Link from "next/link";
import { buttonClass } from "@/components/ui";
import { AVATAR_COLORS } from "@/lib/avatar-colors";
import styles from "./WelcomeView.module.css";

export function WelcomeView({ notice }: { notice?: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="flex justify-end gap-2 border-b border-line px-5 py-3">
        <Link href="/login" className={buttonClass({ variant: "ghost" })}>
          登入
        </Link>
        <Link href="/signup" className={buttonClass()}>
          註冊
        </Link>
      </header>
      <div className="flex flex-1 flex-col justify-center gap-3 px-8 pb-24">
        {notice}
        <div aria-hidden="true" className="flex -space-x-2">
          {AVATAR_COLORS.slice(0, 5).map((c, i) => (
            <span
              key={c.value}
              className={`${styles.ball} size-12 rounded-full border-2 border-surface`}
              style={{ backgroundColor: c.value, animationDelay: `${i * 0.12}s` }}
            />
          ))}
        </div>
        <h1 className="text-3xl font-bold">嗨，歡迎！</h1>
        <p className="text-sm text-ink-muted">分工、回報、求助，一起把專題做完。</p>
      </div>
    </main>
  );
}
