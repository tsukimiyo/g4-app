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
import { DeleteProject } from "./DeleteProject";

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
  /** 現在的使用者是不是建立專題的人：只有建立者可以分工（避免多人同時編輯互相蓋掉） */
  isOwner: boolean;
  /** 建立者的顯示名稱，給其他組員看「等待 XX 分工」 */
  ownerName: string | null;
  /** 我負責、但還沒設定回報頻率的任務數；> 0 時顯示提醒 */
  unsetFrequencyCount?: number;
  /** 頁面最上方的提示（例如 Mock 模式） */
  notice?: React.ReactNode;
};

export function HomeView({
  pid,
  project,
  members,
  active,
  open,
  tasks,
  isOwner,
  ownerName,
  unsetFrequencyCount = 0,
  notice,
}: HomeViewProps) {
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
  const owner = ownerName ?? "建立專題的人";
  // 等待全組確認時，每個人都要能進確認頁；其他分工頁只有建立者能進
  const pending = open?.status === "pending";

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
          {pending ? (
            <>
              <Banner tone="warn" title="分工等待全組確認">
                請確認你負責的工作；有問題可以在確認頁提出修改。
              </Banner>
              <Link href={openHref} className={buttonClass({ block: true })}>
                前往確認
              </Link>
            </>
          ) : isOwner ? (
            <>
              <Banner tone="warn" title="還沒有生效的分工">
                {open ? "有一份分工草稿還在調整中。" : "從討論逐字稿或手動分配開始排出分工。"}
              </Banner>
              <Link href={openHref} className={buttonClass({ block: true })}>
                {open ? "繼續分工" : "開始分工"}
              </Link>
            </>
          ) : (
            <Banner tone="warn" title={open ? `${owner} 正在排分工` : `等待 ${owner} 開始分工`}>
              分工由建立專題的人負責。排好並送出後，你會在這裡看到「前往確認」。
            </Banner>
          )}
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

          {/* 回報頻率：每個人改自己負責的任務，不用重新分工（頻率頁對非負責人只顯示查看） */}
          {unsetFrequencyCount > 0 && (
            <Banner tone="warn" title="還沒設定回報頻率" className="mt-4">
              你負責的工作有 {unsetFrequencyCount} 項還沒設定回報頻率。
            </Banner>
          )}
          <Link
            href={`/p/${pid}/division/frequency`}
            className={`${buttonClass({ variant: unsetFrequencyCount > 0 ? "primary" : "ghost", block: true })} mt-4`}
          >
            設定我的回報頻率
          </Link>

          {/* 已生效的分工不能直接改：要另外排一份新版本草稿，全組確認後才取代 */}
          {pending ? (
            <Link href={openHref} className={`${buttonClass({ block: true })} mt-4`}>
              新版分工等待確認：前往確認
            </Link>
          ) : isOwner ? (
            <Link
              href={openHref}
              className={`${buttonClass({ variant: "ghost", block: true })} mt-4`}
            >
              {open ? "繼續調整新版分工" : "重新分工（建立新版本）"}
            </Link>
          ) : (
            <p className="mt-4 text-center text-xs text-ink-muted">
              {open
                ? `${owner} 正在調整新版分工，送出後會請大家確認。`
                : `分工要調整的話，請找 ${owner}。`}
            </p>
          )}
        </>
      )}

      {/* 刪除專題：只有建立者看得到，API 也會再檢查一次 */}
      {isOwner && <DeleteProject pid={pid} title={project.title} />}
    </main>
  );
}
