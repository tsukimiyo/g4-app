"use client";

// 貢獻表頁最上方：期末貢獻表確認與互評的狀態（12/13 組上需求；12/19 組上決議修改）。owner：D
// 只放狀態與連結；清單本身顯示在下面每個人的卡片（ContribView）。截止日還沒到 = 不顯示。
// 不顯示版本，也不顯示誰同意（只顯示人數）。
import Link from "next/link";
import type { ContributionReview } from "@/lib/schemas/week3-contribution-review";
import { deadlineText } from "./MilestoneList";
import { TaLink } from "./TaLink";

const TA_EMAIL_TEXT = {
  sent: "已寄給助教。",
  failed: "寄給助教失敗，請複製下面的助教連結自己寄。",
  no_ta: "這個專題沒有填助教信箱，請複製下面的助教連結自己寄。",
  not_configured: "網站還沒設定寄信，請複製下面的助教連結自己寄。",
} as const;

export function ContribReviewSummary({ pid, review }: { pid: string; review: ContributionReview }) {
  const p = `/p/${encodeURIComponent(pid)}`;
  const chat = `${p}/chat/${encodeURIComponent(review.channelId)}`;
  const { accepts, rejects, needed } = review.votes;
  if (review.closedAt) {
    return (
      <section className="mb-4 space-y-2 text-xs">
        <p className="font-bold">
          期末貢獻表與互評已經結束。{review.taEmail ? TA_EMAIL_TEXT[review.taEmail] : ""}
        </p>
        {review.finalKind === "timeout" && (
          <p className="text-ink-muted">期限內沒有同意過半，寄出的是期限到時的貢獻表草稿。</p>
        )}
        {review.taPath && <TaLink path={review.taPath} />}
      </section>
    );
  }
  return (
    <section className="mb-4 space-y-2 text-xs">
      <p className="font-bold">{deadlineText(review.deadlineAt)} 前要完成貢獻表確認與互評</p>
      {review.draft === null ? (
        <p className="text-ink-muted">
          下面有漏寫或寫錯的，到「貢獻表確認」聊天室說，再請 AI 整理成貢獻表。
        </p>
      ) : review.confirmed ? (
        <p className="text-ink-muted">貢獻表已確認，不能再修改。</p>
      ) : (
        <p className="text-warn">
          還沒確認：{accepts} 人同意（要 {needed} 人）
          {rejects > 0 && `・${rejects} 人拒絕`}
        </p>
      )}
      <p className="text-ink-muted">
        互評：{review.peer.submittedCount}／{review.peer.memberCount} 人完成
        {review.peer.submitted ? "（你已完成）" : ""}
      </p>
      {!review.confirmed && (
        <Link href={chat} className="block font-bold underline">
          到「貢獻表確認」聊天室討論 ›
        </Link>
      )}
      <Link href={`${p}/evaluate`} className="block font-bold underline">
        {review.peer.submitted ? "修改我的互評 ›" : "前往互評 ›"}
      </Link>
    </section>
  );
}
