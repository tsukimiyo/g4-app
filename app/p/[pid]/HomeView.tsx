// 專題首頁的畫面：成員、生效後的分工表。資料由 page.tsx 從 Supabase 讀，Mock 模式用假資料。owner：B
import Link from "next/link";
import {
  AvatarList,
  Banner,
  Card,
  MemberName,
  ProgressChip,
  SectionLabel,
  Tag,
  buttonClass,
} from "@/components/ui";

export type HomeViewProps = {
  pid: string;
  project: {
    title: string;
    course: string;
    teamName: string;
    finalDeadline: string;
    memberCount: number;
  };
  members: { id: string; displayName: string; color: string }[];
  /** 目前生效的分工版本；null = 還沒有 */
  active: { version: number } | null;
  /** 還在調整或等待確認的草稿 */
  open: { id: string; status: string } | null;
  tasks: {
    id: string;
    title: string;
    deadline: string | null;
    progress: number;
    assignees: { memberId: string; part: string | null }[];
  }[];
  /** 頁面最上方的提示（例如 Mock 模式） */
  notice?: React.ReactNode;
};

export function HomeView({ pid, project, members, active, open, tasks, notice }: HomeViewProps) {
  // A 的分工調整頁、確認頁要從網址的 draftId 讀草稿，沒帶會出現「未指定草稿」
  const draftQuery = open ? `?draftId=${encodeURIComponent(open.id)}` : "";
  const openHref = open
    ? open.status === "pending"
      ? `/p/${pid}/division/confirm${draftQuery}`
      : `/p/${pid}/division/edit${draftQuery}`
    : `/p/${pid}/division/import`;
  const memberById = new Map(members.map((m) => [m.id, m]));
  const busyIds = new Set(tasks.flatMap((t) => t.assignees.map((a) => a.memberId)));
  const idle = members.filter((m) => !busyIds.has(m.id));

  return (
    <main className="mx-auto w-full max-w-[480px] px-4 py-5">
      {notice}
      <Link
        href="/"
        className="-ml-1 inline-flex items-center gap-0.5 px-1 py-2 text-sm font-medium text-ink-muted hover:text-ink"
      >
        ‹ 我的專題
      </Link>
      <h1 className="mt-1 text-xl font-bold">{project.title}</h1>
      <p className="mb-3 text-sm text-ink-muted">
        {project.course}｜{project.teamName}｜最終截止 {project.finalDeadline}
      </p>

      <div className="mb-1 flex items-center justify-between gap-2">
        <AvatarList items={members.map((m) => ({ member: m }))} />
        <Link href={`/p/${pid}/invite`} className={buttonClass({ variant: "ghost", size: "sm" })}>
          邀請組員（{members.length}/{project.memberCount}）
        </Link>
      </div>

      {!active && (
        <div className="mt-4 space-y-3">
          {open?.status === "pending" ? (
            <Banner tone="warn" title="分工等待全組確認">
              <Link href={openHref} className="underline">
                前往確認
              </Link>
            </Banner>
          ) : (
            <Banner tone="warn" title="還沒有生效的分工">
              {open ? "有一份分工草稿還在調整中。" : "從討論逐字稿或手動分配開始排出分工。"}
            </Banner>
          )}
          <Link href={openHref} className={buttonClass({ block: true })}>
            {open ? "繼續分工" : "開始分工"}
          </Link>
        </div>
      )}

      {active && (
        <>
          {idle.length > 0 && (
            <Banner tone="warn" title="有人還沒有分到工作" className="mt-4">
              {idle.map((m) => m.displayName).join("、")}
            </Banner>
          )}

          <SectionLabel>分工表（第 {active.version} 版）</SectionLabel>
          {tasks.length === 0 ? (
            <Card description="這個版本沒有任務。" />
          ) : (
            <ul className="space-y-2">
              {tasks.map((t) => (
                <li key={t.id}>
                  <Card>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold">{t.title}</p>
                        <p className="text-xs text-ink-muted">截止 {t.deadline ?? "未定"}</p>
                      </div>
                      <ProgressChip value={t.progress} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                      {t.assignees.length === 0 ? (
                        <Tag tone="warn">未指派</Tag>
                      ) : (
                        t.assignees.map((a) => {
                          const m = memberById.get(a.memberId);
                          return m ? (
                            <MemberName key={a.memberId} member={m} part={a.part} />
                          ) : null;
                        })
                      )}
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          )}

          {/* 已生效的分工不能直接改：要另外排一份新版本草稿，全組確認後才取代 */}
          <Link
            href={openHref}
            className={`${buttonClass({ variant: "ghost", block: true })} mt-4`}
          >
            {open ? "繼續調整新版分工" : "重新分工（建立新版本）"}
          </Link>
        </>
      )}
    </main>
  );
}
