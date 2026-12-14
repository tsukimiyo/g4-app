// 兩次質疑的事件：依序列出回報、疑問、重新回報、疑問，點開才顯示（個人頁的事件卡與事件頁共用，12/14 組上決議）。owner：D
import { AiLabel } from "@/components/ui/AiLabel";
import { ProgressChip } from "@/components/ui";
import type { DisputeEntry } from "@/lib/schemas/week2-coordination";

export function DisputeHistory({ entries }: { entries: readonly DisputeEntry[] }) {
  let asked = 0;
  return (
    <details className="rounded-lg border border-line bg-surface text-sm">
      <summary className="cursor-pointer px-3 py-2.5 font-bold">查看回報與疑問</summary>
      <ol className="space-y-2 border-t border-line p-3">
        {entries.map((e, i) =>
          e.kind === "question" ? (
            <li key={i} className="ml-3 border-l-4 border-danger pl-2">
              <p className="flex items-center gap-1.5 text-xs font-bold text-danger">
                第 {++asked} 次疑問 <AiLabel />
              </p>
              <p className="break-words">{e.text ?? "（疑問沒有改寫成功，不公開原文）"}</p>
            </li>
          ) : (
            <li key={i}>
              <p className="flex items-center gap-1.5 text-xs font-bold text-ink-muted">
                {e.kind === "rereport" ? "重新回報" : "回報"}
                <ProgressChip value={e.progress} />
              </p>
              <p className="break-words">{e.note || "（沒有寫說明）"}</p>
            </li>
          ),
        )}
      </ol>
    </details>
  );
}
