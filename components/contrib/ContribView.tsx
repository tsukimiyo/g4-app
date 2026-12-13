"use client";

// 貢獻表的畫面。owner：B（Week 2 負責／合作；Week 3 加上完工、幫忙、接手、協調與回報、檢查次數）
import { Fragment, useEffect, useState } from "react";
import { PageHeader } from "@/components/nav/PageHeader";
import { SectionLabel } from "@/components/nav/labels";
import { Avatar, Banner } from "@/components/ui";
import type { ReactNode } from "react";
import type { Contribution } from "./contrib-model";
import { groupByKind, loadWeek3Contributions, type Week3Contrib } from "./contrib-week3";
import { ContribReviewSummary } from "./ContribReviewSummary";

export function ContribView({
  pid,
  rows,
  myId,
  children,
}: {
  pid: string;
  /** null = 讀取失敗 */
  rows: Contribution[] | null;
  myId: string | null;
  children?: ReactNode;
}) {
  const [extra, setExtra] = useState<Map<string, Week3Contrib> | null>(null);
  const [extraFailed, setExtraFailed] = useState(false);
  useEffect(() => {
    loadWeek3Contributions(pid).then(setExtra, () => setExtraFailed(true));
  }, [pid]);
  const me = rows?.find((r) => r.member.id === myId);
  const others = rows?.filter((r) => r !== me) ?? [];
  return (
    <main>
      {children}
      <PageHeader title="貢獻表" back={`/p/${encodeURIComponent(pid)}/other`} />
      <div className="px-5 py-4">
        {!rows && <Banner tone="danger" title="讀取貢獻表失敗，請重新整理" />}
        {/* D（12/13）：期末貢獻表確認的結果 */}
        <ContribReviewSummary
          pid={pid}
          names={new Map((rows ?? []).map((r) => [r.member.id, r.member.displayName]))}
        />
        {extraFailed && (
          <Banner tone="warn" title="幫忙、接手、協調的紀錄讀取失敗，請重新整理" className="mb-3" />
        )}
        {me && (
          <div className="rounded-card border-2 border-ink p-3">
            <Row row={me} name="我" extra={extra?.get(me.member.id)} />
          </div>
        )}
        {others.length > 0 && <SectionLabel>組員</SectionLabel>}
        <ul>
          {others.map((r) => (
            <li key={r.member.id} className="border-b border-line py-3 last:border-b-0">
              <Row row={r} name={r.member.displayName} extra={extra?.get(r.member.id)} />
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}

function Row({ row, name, extra }: { row: Contribution; name: string; extra?: Week3Contrib }) {
  return (
    <>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
        <Avatar member={row.member} size="sm" />
        {name}
      </h3>
      <dl className="grid grid-cols-[3rem_1fr] gap-y-1 text-[13px]">
        <dt className="text-ink-muted">負責</dt>
        <dd className="min-w-0 break-words">
          {row.owned.length === 0 && <span className="text-ink-muted">—</span>}
          {row.owned.map((title, i) => (
            <p key={i}>{title}</p>
          ))}
        </dd>
        <dt className="text-ink-muted">合作</dt>
        <dd className="min-w-0 break-words">
          {row.shared.length === 0 && <span className="text-ink-muted">—</span>}
          {row.shared.map((s, i) => (
            <p key={i}>
              {s.title}
              {s.part && `・${s.part}`}
              <span className="text-ink-muted">（與{s.partners.join("、")}合作）</span>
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
      {extra && (
        <p className="mt-1.5 text-xs text-ink-muted">
          回報 {extra.reportCount} 次・檢查 {extra.reviewCount} 次
        </p>
      )}
    </>
  );
}
