"use client";

// 結束投票：發起按鈕＋票數＋同意／不同意。事件頁與事件聊天室共用（12/13 組上回饋：聊天室裡就能按）。
// 橘色：協調人發起「協調完了」；紅色：任何人都可以發起「我們自己解決了」（方案還沒採用時）。
import { Button } from "@/components/ui";
import type { Week3EventDetail } from "@/lib/schemas/week3-events";
import type { EventPermissions } from "./event-model";

export function EndVote({
  detail,
  can,
  busy,
  onStart,
  onVote,
}: {
  detail: Week3EventDetail;
  can: EventPermissions;
  /** 正在送出的動作：start_end、end-yes、end-no；其他值也會讓按鈕停用 */
  busy: string | null;
  onStart: () => void;
  onVote: (choice: "yes" | "no") => void;
}) {
  const red = detail.event.severity === "red";
  return (
    <>
      {can.startEnd && (
        <Button
          block
          variant={red ? "ghost" : "primary"}
          loading={busy === "start_end"}
          disabled={busy !== null}
          onClick={onStart}
        >
          {red ? "我們自己解決了，發起結束投票" : "協調完了，發起結束投票"}
        </Button>
      )}
      {detail.endVote && (
        <div className="rounded-card border border-line bg-surface p-3">
          <p className="text-sm font-bold">{red ? "結束事件投票" : "協調結束投票"}</p>
          <p className="mt-1 text-sm">
            同意 {detail.endVote.yes}・不同意 {detail.endVote.no}
            <span className="text-ink-muted">（要 {detail.endVote.needed} 人同意）</span>
          </p>
          {detail.endVote.passed && (
            <p className="mt-1 text-sm text-ok">已過半，{red ? "事件結束" : "協調結束"}</p>
          )}
          {can.voteEnd && (
            <div className="mt-2 flex gap-2">
              {(["yes", "no"] as const).map((choice) => (
                <Button
                  key={choice}
                  variant={detail.myEndVote === choice ? "primary" : "ghost"}
                  size="sm"
                  block
                  loading={busy === `end-${choice}`}
                  disabled={busy !== null}
                  onClick={() => onVote(choice)}
                >
                  {choice === "yes" ? "同意" : "不同意"}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
