"use client";

// 個人頁「需要處理」的淺藍卡片：期末貢獻表討論、期末互評（12/19 組上決議，取代「專題截止通知」）。owner：D
// 專題截止日到了才有；寄給助教之後就不顯示。
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { deadlineText } from "@/components/contrib/MilestoneList";
import { loadContribReview } from "@/components/contrib/contrib-review-data";
import { buttonClass } from "@/components/ui";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import type { ContributionReview } from "@/lib/schemas/week3-contribution-review";

type Card = { key: string; label: string; title: string; body: string; href: string; action: string };

export function finalReviewCards(pid: string, review: ContributionReview | null): Card[] {
  if (!review || review.closedAt) return [];
  const p = `/p/${encodeURIComponent(pid)}`;
  const chat = `${p}/chat/${encodeURIComponent(review.channelId)}`;
  const cards: Card[] = [];
  // 已經同意、或貢獻表已確認 = 這邊沒有要做的事
  if (review.confirmed === null && review.votes.mine !== "accept") {
    const waitingVote = review.draft !== null && review.votes.mine === null;
    cards.push({
      key: "final-contrib",
      label: "期末貢獻表",
      title: waitingVote ? "看貢獻表，按同意或拒絕" : "專題截止日到了，一起確認貢獻表",
      body: waitingVote
        ? "同意過半就定案，之後不能再改。有要改的地方先到「貢獻表確認」聊天室說。"
        : review.votes.mine === "reject"
          ? "你拒絕了目前的貢獻表。到「貢獻表確認」聊天室說明要改哪裡，再請 AI 更新。"
          : "到「貢獻表確認」聊天室說說每個人做了什麼，再請 AI 整理成貢獻表。",
      href: waitingVote ? `${p}/contrib?chat=${encodeURIComponent(review.channelId)}` : chat,
      action: waitingVote ? "查看貢獻表" : "前往討論",
    });
  }
  if (!review.peer.submitted) {
    cards.push({
      key: "final-peer",
      label: "期末互評",
      title: "幫每位組員（含自己）評分",
      body: "0 到 10 分，評語可以不寫。只有助教看得到，組員彼此看不到。",
      href: `${p}/evaluate`,
      action: "前往互評",
    });
  }
  return cards.map((c) => ({ ...c, body: `${c.body}\n${deadlineText(review.deadlineAt)} 前完成` }));
}

/** 截止日還沒到、demo、讀取失敗 = 沒有卡片 */
export function useFinalReviewCards(pid: string, enabled: boolean, version: number): Card[] {
  const [review, setReview] = useState<ContributionReview | null>(null);
  const reload = useCallback(() => {
    if (!enabled) return;
    loadContribReview(pid).then(setReview, () => undefined);
  }, [pid, enabled]);
  useEffect(reload, [reload, version]);
  // 有人更新、投票、寄出 → 卡片跟著變
  useLiveRefresh(
    [
      { table: "contribution_reviews", filter: `project_id=eq.${pid}` },
      { table: "contribution_review_votes", filter: `project_id=eq.${pid}` },
    ],
    reload,
    { enabled },
  );
  return enabled ? finalReviewCards(pid, review) : [];
}

export function FinalReviewCard({ card }: { card: Card }) {
  return (
    <div className="rounded-card border-l-4 border-l-info bg-info-soft px-3 py-2.5">
      <p className="text-xs font-bold text-info">{card.label}</p>
      <p className="break-words text-base font-bold">{card.title}</p>
      <p className="whitespace-pre-line break-words text-sm text-ink">{card.body}</p>
      <Link href={card.href} className={`${buttonClass({ size: "sm" })} mt-2 inline-block`}>
        {card.action}
      </Link>
    </div>
  );
}
