"use client";

// 貢獻表頁最上方：期末貢獻表確認的狀態（12/13 組上需求）。owner：D
// 只放狀態與連結；清單本身顯示在下面每個人的卡片（ContribView）。截止日還沒到 = 不顯示。
import Link from "next/link";
import type { ContributionReview } from "@/lib/schemas/week3-contribution-review";
import { TaLink } from "./TaLink";

export function ContribReviewSummary({
  pid,
  review,
  names,
}: {
  pid: string;
  review: ContributionReview;
  /** memberId → 顯示名稱 */
  names: ReadonlyMap<string, string>;
}) {
  const chat = `/p/${encodeURIComponent(pid)}/chat/${encodeURIComponent(review.channelId)}`;
  const confirmed = review.confirmedVersion !== null && review.confirmedVersion === review.version;
  const { memberIds, needed } = review.votes;
  return (
    <section className="mb-4 space-y-2 text-xs">
      {review.draft === null ? (
        <p className="text-ink-muted">
          專題截止日到了。下面有漏寫或寫錯的，到「貢獻表確認」聊天室說，再請 AI 整理。
        </p>
      ) : confirmed ? (
        <p className="text-ok">第 {review.version} 版，全組過半確認</p>
      ) : (
        <p className="text-warn">
          第 {review.version} 版草稿，還沒確認（{memberIds.length}／{needed} 人確認
          {memberIds.length > 0 && `：${memberIds.map((id) => names.get(id) ?? "組員").join("、")}`}
          ）{review.confirmed && `。助教看到的還是第 ${review.confirmedVersion} 版`}
        </p>
      )}
      {review.taPath && <TaLink path={review.taPath} />}
      <Link href={chat} className="block font-bold underline">
        {confirmed ? "到「貢獻表確認」聊天室 ›" : "到「貢獻表確認」聊天室討論與確認 ›"}
      </Link>
    </section>
  );
}
