"use client";

// 貢獻表的畫面。owner：B（Week 2 負責；Week 3 加上完工、幫忙、接手、協調與回報、檢查次數）
// 期末確認整理過之後（D，12/13），每個人的卡片改顯示最新一版的清單，不再用系統紀錄
import { Fragment, useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/nav/PageHeader";
import { SectionLabel } from "@/components/nav/labels";
import { Avatar, Banner } from "@/components/ui";
import type { ReactNode } from "react";
import type { ContributionReview } from "@/lib/schemas/week3-contribution-review";
import { reviewedSections, type Contribution, type ReviewedSection } from "./contrib-model";
import { loadContribReview } from "./contrib-review-data";
import { groupByKind, loadWeek3Contributions, type Week3Contrib } from "./contrib-week3";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { ContribConfirm } from "./ContribConfirm";
import { ContribReviewSummary } from "./ContribReviewSummary";
import { Partners, ReviewedList } from "./ReviewedList";

export function ContribView({
  pid,
  rows,
  myId,
  chatId,
  children,
}: {
  pid: string;
  /** 從哪個聊天室點進來（返回鍵回那裡）；null = 回「其他」 */
  chatId: string | null;
  /** null = 讀取失敗 */
  rows: Contribution[] | null;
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
  // 看的時候有人更新或確認 → 換成最新的一版，不會確認到舊的清單
  useLiveRefresh(
    [
      { table: "contribution_reviews", filter: `project_id=eq.${pid}` },
      { table: "contribution_review_votes", filter: `project_id=eq.${pid}` },
    ],
    reloadReview,
  );
  const me = rows?.find((r) => r.member.id === myId);
  const others = rows?.filter((r) => r !== me) ?? [];
  const names = new Map((rows ?? []).map((r) => [r.member.id, r.member.displayName]));
  // 草稿一定是最新的一版；確認後 draft 跟正式版本相同
  const items = review?.draft ?? null;
  const sectionsOf = (id: string) => (items ? reviewedSections(items, id, names) : null);
  // 等知道有沒有整理過的版本再顯示，避免先閃出系統紀錄
  const ready = review !== undefined;
  return (
    <main>
      {children}
      <PageHeader
        title="貢獻表"
        back={`/p/${encodeURIComponent(pid)}/${chatId ? `chat/${chatId}` : "other"}`}
      />
      <div className="px-5 py-4">
        {!rows && <Banner tone="danger" title="讀取貢獻表失敗，請重新整理" />}
        {review && <ContribReviewSummary pid={pid} review={review} names={names} />}
        {reviewFailed && <Banner tone="danger" title="讀取貢獻表失敗，請重新整理" />}
        {!ready && !reviewFailed && <p className="text-sm text-ink-muted">讀取中…</p>}
        {extraFailed && (
          <Banner tone="warn" title="幫忙、接手、協調的紀錄讀取失敗，請重新整理" className="mb-3" />
        )}
        {ready && me && (
          <div className="rounded-card border-2 border-ink p-3">
            <Row
              row={me}
              name="我"
              extra={extra?.get(me.member.id)}
              sections={sectionsOf(me.member.id)}
            />
          </div>
        )}
        {ready && others.length > 0 && <SectionLabel>組員</SectionLabel>}
        <ul>
          {(ready ? others : []).map((r) => (
            <li key={r.member.id} className="border-b border-line py-3 last:border-b-0">
              <Row
                row={r}
                name={r.member.displayName}
                extra={extra?.get(r.member.id)}
                sections={sectionsOf(r.member.id)}
              />
            </li>
          ))}
        </ul>
        {review && rows && (
          <ContribConfirm pid={pid} review={review} onChange={setReview} reload={reloadReview} />
        )}
      </div>
    </main>
  );
}

function Row({
  row,
  name,
  extra,
  sections,
}: {
  row: Contribution;
  name: string;
  extra?: Week3Contrib;
  /** 整理過的貢獻表；null = 還沒整理，用分工與系統紀錄 */
  sections: ReviewedSection[] | null;
}) {
  return (
    <>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
        <Avatar member={row.member} size="sm" />
        {name}
      </h3>
      {sections ? (
        <ReviewedList sections={sections} />
      ) : (
        <dl className="grid grid-cols-[3rem_1fr] gap-y-1 text-[13px]">
          <dt className="text-ink-muted">負責</dt>
          <dd className="min-w-0 break-words">
            {row.tasks.length === 0 && <span className="text-ink-muted">—</span>}
            {row.tasks.map((t, i) => (
              <p key={i}>
                {t.title}
                {t.part && `・${t.part}`}
                <Partners names={t.partners} />
              </p>
            ))}
          </dd>
          {extra &&
            groupByKind(extra.contributions)
              .filter((g) => g.items.length > 0)
              .map((g) => (
                <Fragment key={g.kind}>
                  <dt className="text-ink-muted">{g.label}</dt>
                  <dd className="min-w-0 break-words">
                    {g.items.map((item, i) => (
                      <p key={i}>{item}</p>
                    ))}
                  </dd>
                </Fragment>
              ))}
        </dl>
      )}
      {extra && (
        <p className="mt-1.5 text-xs text-ink-muted">
          回報 {extra.reportCount} 次・檢查 {extra.reviewCount} 次
        </p>
      )}
    </>
  );
}
