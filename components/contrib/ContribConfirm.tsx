"use client";

// 貢獻表頁最下面：看完清單後確認這一版；過半後顯示有沒有寄給助教。只有這裡能確認，聊天室不行。owner：D
import { useState } from "react";
import { Banner, Button } from "@/components/ui";
import type {
  ContributionReview,
  TaContributionEmail,
} from "@/lib/schemas/week3-contribution-review";
import { confirmContribReview } from "./contrib-review-data";

const TA_EMAIL_TEXT: Record<TaContributionEmail, string> = {
  sent: "已把貢獻表的連結寄給助教。",
  failed: "寄給助教失敗，請複製最上面的助教連結自己寄。",
  no_ta: "這個專題沒有填助教信箱，請複製最上面的助教連結自己寄。",
  not_configured: "網站還沒設定寄信，請複製最上面的助教連結自己寄。",
};

export function ContribConfirm({
  pid,
  review,
  onChange,
  reload,
}: {
  pid: string;
  review: ContributionReview;
  onChange: (review: ContributionReview | null) => void;
  /** 確認失敗（例如剛有人更新成新的一版）時重新讀取 */
  reload: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 剛按的這一票讓它過半：寄給助教的結果 */
  const [taEmail, setTaEmail] = useState<TaContributionEmail | null>(null);
  const confirmed = review.confirmedVersion !== null && review.confirmedVersion === review.version;

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const result = await confirmContribReview(pid, review.version);
      onChange(result.review);
      setTaEmail(result.taEmail);
    } catch (e) {
      setError(e instanceof Error ? e.message : "確認失敗，請再試一次");
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-2 text-xs">
      {review.draft !== null && !confirmed && !review.votes.mine && (
        <Button block loading={busy} onClick={() => void confirm()}>
          確認第 {review.version} 版貢獻表
        </Button>
      )}
      {review.draft !== null && !confirmed && review.votes.mine && (
        <p role="status" className="text-ok">
          你已確認第 {review.version} 版，等其他組員確認。
        </p>
      )}
      {confirmed && taEmail && (
        <p role="status" className={taEmail === "sent" ? "text-ok" : "text-warn"}>
          全組過半確認了。{TA_EMAIL_TEXT[taEmail]}
        </p>
      )}
      {error && <Banner tone="danger" title={error} />}
    </div>
  );
}
