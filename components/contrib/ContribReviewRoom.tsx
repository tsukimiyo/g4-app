"use client";

// 「貢獻表確認」聊天室上方的面板（12/13 組上需求）。owner：D
// 大家在聊天室討論 → 按標題列的「更新貢獻表」，AI 依討論產生新的一版 → 到貢獻表頁同意或拒絕，同意過半就定案。
// 12/19 組上決議：不顯示版本；定案後不能再改（沒有更新鍵）；不顯示綠字
// 清單可能很長，這裡不顯示，連到貢獻表頁看。
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Banner, Button } from "@/components/ui";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import type { ContributionReview } from "@/lib/schemas/week3-contribution-review";
import type { ChatPeople } from "@/components/chat/chat-data";
import {
  isContribReviewChannel,
  loadContribReview,
  updateContribReview,
} from "./contrib-review-data";

export function useContribReviewRoom({
  pid,
  cid,
  people,
  messageCount,
}: {
  pid: string;
  cid: string;
  people: ChatPeople | null;
  /** 聊天室已載入的訊息數；有新訊息就重新讀「幾則新討論」 */
  messageCount: number;
}): {
  /** null = 還不知道是不是「貢獻表確認」聊天室 */
  active: boolean | null;
  /** 標題列的按鈕，取代一般聊天室的「整理成分工草稿」 */
  button: ReactNode;
  panel: ReactNode;
} {
  const [active, setActive] = useState<boolean | null>(null);
  const [review, setReview] = useState<ContributionReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 剛按完更新的結果：沒有改動、還沒共識的問題（只有按的人看得到） */
  const [outcome, setOutcome] = useState<{ changed: boolean; openQuestions: string[] } | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    isContribReviewChannel(cid).then((yes) => {
      if (!cancelled) setActive(yes);
    });
    return () => {
      cancelled = true;
    };
  }, [cid]);

  const reload = useCallback(() => {
    if (!active) return;
    loadContribReview(pid).then(
      (r) => setReview(r && r.channelId === cid ? r : null),
      () => undefined,
    );
  }, [active, pid, cid]);
  useEffect(reload, [reload, messageCount]);
  useLiveRefresh(
    [
      { table: "contribution_reviews", filter: `project_id=eq.${pid}` },
      { table: "contribution_review_votes", filter: `project_id=eq.${pid}` },
    ],
    reload,
    { enabled: active === true },
  );

  if (!active || !review || !people) return { active, button: null, panel: null };

  const locked = review.confirmed !== null || review.closedAt !== null;
  const canUpdate = review.allowAi && (review.draft === null || review.newMessages > 0);

  async function update() {
    if (!review) return;
    setBusy(true);
    setError(null);
    setOutcome(null);
    try {
      const { review: next, ...result } = await updateContribReview(pid, review.version);
      setReview(next);
      setOutcome(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失敗，請再試一次");
      reload();
    } finally {
      setBusy(false);
    }
  }

  const button = review.allowAi && !locked && (
    <Button size="sm" loading={busy} disabled={busy || !canUpdate} onClick={() => void update()}>
      {busy ? "整理中…" : review.draft === null ? "整理成貢獻表" : "更新貢獻表"}
    </Button>
  );
  const panel = (
    <div className="space-y-2 border-b border-line bg-info-soft/40 px-4 py-3 text-sm">
      <p className="font-bold">
        期末貢獻表確認
        <span className="ml-1 font-normal text-ink-muted">
          {review.closedAt
            ? "・已寄給助教"
            : review.confirmed
              ? "・已確認"
              : review.draft === null
                ? "・還沒有草稿"
                : `・${review.votes.accepts} 人同意（要 ${review.votes.needed} 人）${
                    review.votes.rejects > 0 ? `・${review.votes.rejects} 人拒絕` : ""
                  }`}
        </span>
      </p>
      {review.draft === null && !locked && (
        <p className="text-ink-muted">
          在這裡說說每個人做了什麼（例如「小華也有幫忙做簡報」），再按右上角「整理成貢獻表」。同意過半就定案。
        </p>
      )}
      {locked && <p className="text-ink-muted">貢獻表已經確認，不能再修改。</p>}
      <Link
        href={`/p/${encodeURIComponent(pid)}/contrib?chat=${encodeURIComponent(cid)}`}
        className="block text-xs font-bold underline"
      >
        {review.draft === null && !locked
          ? "看目前的貢獻紀錄 ›"
          : locked || review.votes.mine
            ? "看貢獻表 ›"
            : "看貢獻表並同意或拒絕 ›"}
      </Link>
      {!locked && review.draft !== null && review.newMessages > 0 && (
        <p className="text-xs text-ink-muted">有 {review.newMessages} 則新訊息還沒整理進貢獻表。</p>
      )}
      {!review.allowAi && !locked && (
        <p className="text-xs text-ink-muted">
          這個聊天室關閉了 AI 讀取，要先在聊天室設定打開才能請 AI 整理。
        </p>
      )}
      {outcome && !outcome.changed && (
        <p role="status" className="text-xs text-ink-muted">
          這次的討論沒有要改的地方，貢獻表沒有變。
        </p>
      )}
      {outcome && outcome.openQuestions.length > 0 && (
        <Banner tone="warn" title="還沒有共識，這次沒有改">
          <ul className="list-disc pl-5">
            {outcome.openQuestions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </Banner>
      )}
      {busy && (
        <p role="status" className="text-xs text-ink-muted">
          AI 正在整理，大約要幾十秒…
        </p>
      )}
      {error && <Banner tone="danger" title={error} />}
    </div>
  );
  return { active, button, panel };
}
