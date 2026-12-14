"use client";

// 「貢獻表確認」聊天室上方的面板（12/13 組上需求）。owner：D
// 大家在聊天室討論 → 按標題列的「更新貢獻表」，AI 依討論產生新的一版 → 到貢獻表頁確認，過半才算數。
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

  const confirmedThis =
    review.confirmedVersion !== null && review.confirmedVersion === review.version;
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

  const button = review.allowAi && (
    <Button size="sm" loading={busy} disabled={busy || !canUpdate} onClick={() => void update()}>
      {busy ? "整理中…" : review.draft === null ? "整理成貢獻表" : "更新貢獻表"}
    </Button>
  );
  const panel = (
    <div className="space-y-2 border-b border-line bg-info-soft/40 px-4 py-3 text-sm">
      <p className="font-bold">
        📋 期末貢獻表確認
        <span className="ml-1 font-normal text-ink-muted">
          {review.draft === null
            ? "・還沒有草稿"
            : confirmedThis
              ? `・第 ${review.version} 版已確認`
              : `・第 ${review.version} 版，${review.votes.memberIds.length}／${review.votes.needed} 人確認`}
        </span>
      </p>
      {review.draft === null && (
        <p className="text-ink-muted">
          在這裡說說每個人做了什麼（例如「小華也有幫忙做簡報」），再按右上角「整理成貢獻表」。過半確認才算數。
        </p>
      )}
      <Link
        href={`/p/${encodeURIComponent(pid)}/contrib?chat=${encodeURIComponent(cid)}`}
        className="block text-xs font-bold underline"
      >
        {review.draft === null
          ? "看目前的貢獻紀錄 ›"
          : confirmedThis
            ? "看已確認的貢獻表 ›"
            : review.votes.mine
              ? `看第 ${review.version} 版貢獻表 ›`
              : `看第 ${review.version} 版貢獻表並確認 ›`}
      </Link>
      {review.draft !== null && review.newMessages > 0 && (
        <p className="text-xs text-ink-muted">有 {review.newMessages} 則新訊息還沒整理進貢獻表。</p>
      )}
      {!review.allowAi && (
        <p className="text-xs text-ink-muted">
          這個聊天室關閉了 AI 讀取，要先在聊天室設定打開才能請 AI 整理。
        </p>
      )}
      {outcome && !outcome.changed && (
        <p role="status" className="text-xs text-ink-muted">
          這次的討論沒有要改的地方，貢獻表維持第 {review.version} 版。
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
      {review.version > 0 && !confirmedThis && review.votes.mine && (
        <p className="text-xs text-ok">你已確認這一版，等其他組員確認。</p>
      )}
      {confirmedThis && (
        <p className="text-xs text-ok">
          全組過半確認了。還想修改的話繼續討論，再按「更新貢獻表」產生新的一版（要重新確認）。
        </p>
      )}
      {error && <Banner tone="danger" title={error} />}
    </div>
  );
  return { active, button, panel };
}
