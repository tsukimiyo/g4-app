// 助教查看頁：寄給助教的期末貢獻表，只讀、不用登入。owner：B（W3）｜12/19（D）：人 → 里程碑 → 任務
// 權限 = 連結上的簽章（lib/ta/link.ts）。只放寄出的貢獻表，不放討論內容、信箱、檢查紀錄或互評（互評只在信的附件）。
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MilestoneList } from "@/components/contrib/MilestoneList";
import { Avatar } from "@/components/ui";
import { personGroups } from "@/lib/contrib/contribution-groups";
import { loadFinalContributions } from "@/lib/contrib/review";
import { MOCK_MODE } from "@/lib/mock-mode";
import { createAdminClient } from "@/lib/supabase/admin";
import { projectIdFromTaToken } from "@/lib/ta/link";
import { todayInTaipei } from "@/lib/time";

export const metadata: Metadata = {
  title: "期末貢獻表",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const pid = MOCK_MODE ? null : projectIdFromTaToken(token);
  if (!pid) notFound();
  const data = await loadFinalContributions(createAdminClient(), pid);
  if (!data) notFound();
  const names = new Map(data.members.map((m) => [m.id, m.displayName]));
  return (
    <main className="px-5 py-6">
      <p className="text-sm text-ink-muted">
        {data.course}・{data.teamName}
      </p>
      <h1 className="text-xl font-bold break-words">{data.title}</h1>
      <h2 className="mt-6 mb-2 font-bold">期末貢獻表</h2>
      <ul>
        {data.members.map((m) => (
          <li key={m.id} className="border-b border-line py-3 last:border-b-0">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
              <Avatar member={m} size="sm" />
              {m.displayName}
            </h3>
            <MilestoneList groups={personGroups(data.items, m.id, names, data.milestones)} />
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink-muted">
        {data.finalKind === "confirmed"
          ? "全組同意過半確認"
          : "期限內沒有同意過半，這是期限到時的草稿"}
        （{todayInTaipei(new Date(data.closedAt)).replaceAll("-", "/")}）
      </p>
    </main>
  );
}
