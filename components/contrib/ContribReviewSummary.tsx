"use client";

// 貢獻表頁最上方：期末貢獻表確認的結果（12/13 組上需求）。owner：D
// 截止日還沒到 = 不顯示；確認中 = 連到「貢獻表確認」聊天室；過半確認 = 顯示正式的每人一段。
import Link from "next/link";
import { useEffect, useState } from "react";
import { SectionLabel } from "@/components/nav/labels";
import type { ContributionReview } from "@/lib/schemas/week3-contribution-review";
import { loadContribReview } from "./contrib-review-data";

export function ContribReviewSummary({
  pid,
  names,
}: {
  pid: string;
  /** memberId → 顯示名稱 */
  names: ReadonlyMap<string, string>;
}) {
  const [review, setReview] = useState<ContributionReview | null>(null);
  useEffect(() => {
    loadContribReview(pid).then(setReview, () => undefined);
  }, [pid]);
  if (!review) return null;
  const chat = `/p/${encodeURIComponent(pid)}/chat/${encodeURIComponent(review.channelId)}`;
  const pending = review.confirmedVersion !== review.version;
  return (
    <section className="mb-4">
      <SectionLabel>期末貢獻整理</SectionLabel>
      {review.confirmed ? (
        <div className="rounded-card border border-line p-3 text-sm">
          <p className="mb-2 text-xs text-ok">全組過半確認（第 {review.confirmedVersion} 版）</p>
          <ul className="space-y-1.5">
            {review.confirmed.map((p) => (
              <li key={p.memberId} className="break-words">
                <span className="font-bold">{names.get(p.memberId) ?? "組員"}</span>：{p.text}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rounded-card border border-line p-3 text-sm text-ink-muted">
          專題截止日到了，大家正在「貢獻表確認」聊天室討論，過半確認後會顯示在這裡。
        </p>
      )}
      <Link href={chat} className="mt-2 block text-xs font-bold underline">
        {pending ? "到「貢獻表確認」聊天室討論與確認 ›" : "到「貢獻表確認」聊天室 ›"}
      </Link>
    </section>
  );
}
