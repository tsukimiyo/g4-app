// 貢獻表的畫面。owner：B（Week 2；幫忙、協調、檢查次數等 Week 3 有資料再加）
import { PageHeader } from "@/components/nav/PageHeader";
import { SectionLabel } from "@/components/nav/labels";
import { Avatar, Banner } from "@/components/ui";
import type { ReactNode } from "react";
import type { Contribution } from "./contrib-model";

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
  const me = rows?.find((r) => r.member.id === myId);
  const others = rows?.filter((r) => r !== me) ?? [];
  return (
    <main>
      {children}
      <PageHeader title="貢獻表" back={`/p/${encodeURIComponent(pid)}/other`} />
      <div className="px-5 py-4">
        {!rows && <Banner tone="danger" title="讀取貢獻表失敗，請重新整理" />}
        {me && (
          <div className="rounded-card border-2 border-ink p-3">
            <Row row={me} name="我" />
          </div>
        )}
        {others.length > 0 && <SectionLabel>組員</SectionLabel>}
        <ul>
          {others.map((r) => (
            <li key={r.member.id} className="border-b border-line py-3 last:border-b-0">
              <Row row={r} name={r.member.displayName} />
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}

function Row({ row, name }: { row: Contribution; name: string }) {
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
      </dl>
    </>
  );
}
