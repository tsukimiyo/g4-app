"use client";

// 貢獻表頁最下面：看完清單後同意或拒絕（12/19 組上決議，取代「確認第 N 版」）。只有這裡能投，聊天室不行。owner：D
// 同意過半就定案、不能再改；可以改票。不顯示版本，也不顯示誰同意。
import { useState } from "react";
import { Banner, Button } from "@/components/ui";
import type {
  ContributionReview,
  ContributionVoteChoice,
} from "@/lib/schemas/week3-contribution-review";
import { voteContribReview } from "./contrib-review-data";

export function ContribVote({
  pid,
  review,
  onChange,
  reload,
}: {
  pid: string;
  review: ContributionReview;
  onChange: (review: ContributionReview | null) => void;
  /** 投票失敗（例如剛有人更新成新的一版）時重新讀取 */
  reload: () => void;
}) {
  const [busy, setBusy] = useState<ContributionVoteChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (review.draft === null || review.confirmed !== null || review.closedAt !== null) return null;
  const mine = review.votes.mine;

  async function vote(choice: ContributionVoteChoice) {
    setBusy(choice);
    setError(null);
    try {
      onChange((await voteContribReview(pid, review.version, choice)).review);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失敗，請再試一次");
      reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-4 space-y-2 text-xs">
      {mine && (
        <p role="status" className="text-ink-muted">
          {mine === "accept"
            ? "你已同意這份貢獻表，等其他組員。"
            : "你已拒絕這份貢獻表。到「貢獻表確認」聊天室說明要改哪裡，再請 AI 更新。"}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="ghost"
          loading={busy === "reject"}
          disabled={busy !== null || mine === "reject"}
          onClick={() => void vote("reject")}
        >
          拒絕
        </Button>
        <Button
          loading={busy === "accept"}
          disabled={busy !== null || mine === "accept"}
          onClick={() => void vote("accept")}
        >
          同意
        </Button>
      </div>
      {error && <Banner tone="danger" title={error} />}
    </div>
  );
}
