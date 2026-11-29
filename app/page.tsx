import Link from "next/link";
import { redirect } from "next/navigation";
import { Banner, Button, Card, SectionLabel, buttonClass } from "@/components/ui";
import { MOCK_MODE, mockProject } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/server";

// owner：B（W1）。已登入 → 列出自己的專題；未登入 → 導向 /login
export default async function Home() {
  const hasEnv =
    !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (MOCK_MODE) {
    // 本機沒有 .env.local：用 mocks/ 的假專題，可以點進去走完流程
    return (
      <main className="mx-auto w-full max-w-[480px] px-4 py-5">
        <Banner tone="warn" title="Mock 模式" className="mb-4">
          本機沒有 .env.local，登入、建專題、邀請、加入都不會真的寫進資料庫。
          <br />
          測加入頁的錯誤：/join/BAD-0000（邀請失效）、/join/FULL-0000（人數已滿）。
        </Banner>
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-xl font-bold">我的專題</h1>
          <Link href="/login" className={buttonClass({ variant: "ghost", size: "sm" })}>
            登入頁
          </Link>
        </div>
        <Link href={`/p/${mockProject.id}`} className="block">
          <Card
            title={mockProject.title}
            description={`${mockProject.course}｜${mockProject.teamName}`}
          >
            <p className="mt-1 text-xs text-ink-muted">最終截止 {mockProject.finalDeadline}</p>
          </Card>
        </Link>
        <SectionLabel>其他</SectionLabel>
        <Link href="/p/new" className={buttonClass({ variant: "ghost", block: true })}>
          ＋ 建立新專題
        </Link>
      </main>
    );
  }

  if (!hasEnv) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5">
        <h1 className="text-2xl font-bold">第 4 組專題協作</h1>
        <Banner tone="warn" title="尚未設定 Supabase">
          請照 docs/setup.md 建立 .env.local，才能登入與讀取專題。
        </Banner>
      </main>
    );
  }

  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/login");

  const { data: mine, error: memberError } = await db
    .from("members")
    .select("project_id")
    .eq("user_id", user.id);
  const ids = (mine ?? []).map((m) => m.project_id);
  const { data: projects } = ids.length
    ? await db
        .from("projects")
        .select("id, course, team_name, title, final_deadline")
        .in("id", ids)
        .order("created_at", { ascending: false })
    : { data: [] };

  return (
    <main className="mx-auto w-full max-w-[480px] px-4 py-5">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">我的專題</h1>
        <form action="/auth/signout" method="post">
          <Button type="submit" variant="ghost" size="sm">
            登出
          </Button>
        </form>
      </div>

      {memberError && <Banner tone="danger" title="讀取專題失敗，請重新整理" className="mb-3" />}

      {projects && projects.length > 0 ? (
        <>
          <ul className="space-y-2">
            {projects.map((p) => (
              <li key={p.id}>
                <Link href={`/p/${p.id}`} className="block">
                  <Card title={p.title} description={`${p.course}｜${p.team_name}`}>
                    <p className="mt-1 text-xs text-ink-muted">最終截止 {p.final_deadline}</p>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
          <SectionLabel>其他</SectionLabel>
          <Link href="/p/new" className={buttonClass({ variant: "ghost", block: true })}>
            ＋ 建立新專題
          </Link>
        </>
      ) : (
        <Card title="還沒有專題" description="建立一個新專題，或請組員傳邀請連結給你。">
          <Link href="/p/new" className={`${buttonClass({ block: true })} mt-3`}>
            建立專題
          </Link>
        </Card>
      )}
    </main>
  );
}
