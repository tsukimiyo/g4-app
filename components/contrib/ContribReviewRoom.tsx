"use client";

// 「貢獻表確認」聊天室上方的面板（12/13 組上需求）。owner：D
// 大家在聊天室討論 → 按「AI 依討論更新貢獻表」產生新的一版 → 過半按「確認這一版」才算數。
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Banner, Button } from "@/components/ui";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import type { ContributionReview } from "@/lib/schemas/week3-contribution-review";
import type { ChatPeople } from "@/components/chat/chat-data";
import {
  confirmContribReview,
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
}): ReactNode {
  const [active, setActive] = useState(false);
  const [review, setReview] = useState<ContributionReview | null>(null);
  const [busy, setBusy] = useState<"update" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    { enabled: active },
  );

  if (!active || !review || !people) return null;

  const nameOf = (id: string) =>
    id === people.me.id ? "我" : (people.members.find((m) => m.id === id)?.displayName ?? "組員");
  const confirmedThis =
    review.confirmedVersion !== null && review.confirmedVersion === review.version;
  const canUpdate = review.allowAi && (review.version === 0 || review.newMessages > 0);

  async function run(kind: "update" | "confirm") {
    if (!review) return;
    setBusy(kind);
    setError(null);
    try {
      const next =
        kind === "update"
          ? await updateContribReview(pid, review.version)
          : await confirmContribReview(pid, review.version);
      setReview(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失敗，請再試一次");
      reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2 border-b border-line bg-info-soft/40 px-4 py-3 text-sm">
      <p className="font-bold">
        📋 期末貢獻表確認
        <span className="ml-1 font-normal text-ink-muted">
          {review.version === 0
            ? "・還沒有草稿"
            : confirmedThis
              ? `・第 ${review.version} 版已確認`
              : `・第 ${review.version} 版，${review.votes.memberIds.length}／${review.votes.needed} 人確認`}
        </span>
      </p>
      {review.version === 0 && (
        <p className="text-ink-muted">
          在這裡說說每個人做了什麼（例如「小華也有幫忙做簡報」），再請 AI
          整理成貢獻表。過半確認才算數。
        </p>
      )}
      {review.draft && (
        <details open={!confirmedThis} className="rounded-lg bg-surface px-3 py-2">
          <summary className="cursor-pointer text-xs font-bold text-ink-muted">
            {confirmedThis ? "看已確認的貢獻表" : "看這一版的貢獻表"}
          </summary>
          <ul className="mt-2 space-y-1.5">
            {review.draft.map((p) => (
              <li key={p.memberId} className="break-words">
                <span className="font-bold">{nameOf(p.memberId)}</span>：{p.text}
              </li>
            ))}
          </ul>
          {review.votes.memberIds.length > 0 && (
            <p className="mt-2 text-xs text-ink-muted">
              已確認：{review.votes.memberIds.map(nameOf).join("、")}
            </p>
          )}
        </details>
      )}
      {!review.allowAi && (
        <p className="text-xs text-ink-muted">
          這個聊天室關閉了 AI 讀取，要先在聊天室設定打開才能請 AI 整理。
        </p>
      )}
      <div className="flex gap-2">
        {review.allowAi && (
          <Button
            size="sm"
            variant={review.version === 0 ? "primary" : "ghost"}
            block
            loading={busy === "update"}
            disabled={busy !== null || !canUpdate}
            onClick={() => void run("update")}
          >
            {review.version === 0
              ? "請 AI 整理貢獻表"
              : review.newMessages > 0
                ? `AI 依討論更新（${review.newMessages} 則新訊息）`
                : "沒有新的討論"}
          </Button>
        )}
        {review.version > 0 && !confirmedThis && !review.votes.mine && (
          <Button
            size="sm"
            block
            loading={busy === "confirm"}
            disabled={busy !== null}
            onClick={() => void run("confirm")}
          >
            確認這一版
          </Button>
        )}
      </div>
      {busy === "update" && (
        <p role="status" className="text-xs text-ink-muted">
          AI 正在整理，大約要幾十秒…
        </p>
      )}
      {review.version > 0 && !confirmedThis && review.votes.mine && (
        <p className="text-xs text-ok">你已確認這一版，等其他組員確認。</p>
      )}
      {confirmedThis && (
        <p className="text-xs text-ok">
          全組過半確認了。還想修改的話繼續討論，再請 AI 更新成新的一版（要重新確認）。
        </p>
      )}
      <Link
        href={`/p/${encodeURIComponent(pid)}/contrib`}
        className="block text-xs font-bold underline"
      >
        看貢獻表頁 ›
      </Link>
      {error && <Banner tone="danger" title={error} />}
    </div>
  );
}
