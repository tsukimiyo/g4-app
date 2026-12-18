"use client";

// 貢獻表的畫面。owner：B（Week 2 負責；Week 3 加上完工、幫忙、接手、協調與回報、檢查次數）
// 12/13（D）：期末確認整理過之後，每個人的卡片改顯示最新一版的清單，不再用系統紀錄
// 12/19（D）組上決議：
// - 一律「人 → 里程碑 → 任務」；幫忙的任務寫成幫忙「任務」，不重複寫成負責
// - 完成回報、檢查改成「已完成／應完成」；期末討論開始前只看得到自己的（API 也只給自己的）
// - 同意／拒絕在最下面（ContribVote），不顯示版本與誰同意
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { PageHeader } from "@/components/nav/PageHeader";
import { SectionLabel } from "@/components/nav/labels";
import { Avatar, Banner } from "@/components/ui";
import { buildContributionList, type ContributionTask } from "@/lib/agent/contribution-list";
import { personGroups } from "@/lib/contrib/contribution-groups";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import type {
  ContributionItem,
  ContributionMilestones,
  ContributionReview,
} from "@/lib/schemas/week3-contribution-review";
import { loadContribReview } from "./contrib-review-data";
import { loadWeek3Contributions, type Week3Contrib } from "./contrib-week3";
import { ContribReviewSummary } from "./ContribReviewSummary";
import { ContribVote } from "./ContribVote";
import { MilestoneList } from "./MilestoneList";

type Person = { id: string; displayName: string; color: string };

export function ContribView({
  pid,
  members,
  tasks,
  milestones,
  myId,
  chatId,
  children,
}: {
  pid: string;
  /** 從哪個聊天室點進來（返回鍵回那裡）；null = 回「其他」 */
  chatId: string | null;
  /** 加入順序；null = 讀取失敗 */
  members: Person[] | null;
  /** 生效中的分工（期末還沒整理之前用這個加上系統紀錄） */
  tasks: ContributionTask[];
  milestones: ContributionMilestones;
  myId: string | null;
  children?: ReactNode;
}) {
  const [extra, setExtra] = useState<Map<string, Week3Contrib> | null>(null);
  const [extraFailed, setExtraFailed] = useState(false);
  /** undefined = 讀取中；null = 截止日還沒到 */
  const [review, setReview] = useState<ContributionReview | null>();
  const [reviewFailed, setReviewFailed] = useState(false);
  useEffect(() => {
    loadWeek3Contributions(pid).then(setExtra, () => setExtraFailed(true));
  }, [pid]);
  const reloadReview = useCallback(() => {
    loadContribReview(pid).then(
      (r) => {
        setReview(r);
        setReviewFailed(false);
      },
      () => setReviewFailed(true),
    );
  }, [pid]);
  useEffect(reloadReview, [reloadReview]);
  // 看的時候有人更新或投票 → 換成最新的一版，不會同意到舊的清單
  useLiveRefresh(
    [
      { table: "contribution_reviews", filter: `project_id=eq.${pid}` },
      { table: "contribution_review_votes", filter: `project_id=eq.${pid}` },
    ],
    reloadReview,
  );

  // 寄出的 > 最新的草稿（確認後跟正式版本相同）> 分工加上系統紀錄
  const fromRecords = useMemo(() => {
    if (!extra) return null;
    let n = 0;
    return buildContributionList(
      tasks,
      [...extra.values()].flatMap((m) => m.contributions),
      new Map(tasks.map((t) => [t.taskId, t.title])),
      () => `r${n++}`,
    );
  }, [extra, tasks]);
  const items: ContributionItem[] | null = review?.final ?? review?.draft ?? fromRecords;
  const groupsBy = review ?? milestones;
  const names = new Map((members ?? []).map((m) => [m.id, m.displayName]));
  const ordered = [...(members ?? [])].sort(
    (a, b) => Number(b.id === myId) - Number(a.id === myId),
  );
  const me = ordered.find((m) => m.id === myId);
  const others = ordered.filter((m) => m !== me);
  // 等知道有沒有整理過的版本再顯示，避免先閃出系統紀錄
  const ready = review !== undefined && items !== null;
  const row = (m: Person, name: string) => (
    <Row
      member={m}
      name={name}
      items={items ?? []}
      groupsBy={groupsBy}
      names={names}
      counts={extra?.get(m.id)}
    />
  );
  return (
    <main>
      {children}
      <PageHeader
        title="貢獻表"
        back={`/p/${encodeURIComponent(pid)}/${chatId ? `chat/${chatId}` : "other"}`}
      />
      <div className="px-5 py-4">
        {!members && <Banner tone="danger" title="讀取貢獻表失敗，請重新整理" />}
        {review && <ContribReviewSummary pid={pid} review={review} />}
        {(reviewFailed || extraFailed) && (
          <Banner tone="danger" title="讀取貢獻表失敗，請重新整理" className="mb-3" />
        )}
        {!ready && !reviewFailed && !extraFailed && (
          <p className="text-sm text-ink-muted">讀取中…</p>
        )}
        {ready && me && (
          <div className="rounded-card border-2 border-ink p-3">{row(me, "我")}</div>
        )}
        {ready && others.length > 0 && <SectionLabel>組員</SectionLabel>}
        <ul>
          {(ready ? others : []).map((m) => (
            <li key={m.id} className="border-b border-line py-3 last:border-b-0">
              {row(m, m.displayName)}
            </li>
          ))}
        </ul>
        {review && members && (
          <ContribVote pid={pid} review={review} onChange={setReview} reload={reloadReview} />
        )}
      </div>
    </main>
  );
}

function Row({
  member,
  name,
  items,
  groupsBy,
  names,
  counts,
}: {
  member: Person;
  name: string;
  items: readonly ContributionItem[];
  groupsBy: ContributionMilestones;
  names: ReadonlyMap<string, string>;
  counts?: Week3Contrib;
}) {
  return (
    <>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
        <Avatar member={member} size="sm" />
        {name}
      </h3>
      <MilestoneList groups={personGroups(items, member.id, names, groupsBy)} />
      {counts?.reports && counts.reviews && (
        <p className="mt-1.5 text-xs text-ink-muted">
          完成回報 {counts.reports.done}／{counts.reports.due} 期・完成檢查 {counts.reviews.done}／
          {counts.reviews.due} 次
        </p>
      )}
    </>
  );
}
