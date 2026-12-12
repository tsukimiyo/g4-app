// 把事件聊天室的訊息、問題任務的回報與疑問格式化成送給 LLM 的行。owner：E
// 純函式；測試：tests/unit/clean-summaries.test.ts
// 紅色事件方案、協調摘要共用。
import { TIME_ZONE } from "@/lib/time";

export type EventChatMessage = {
  /** null = 系統訊息或已離開的組員 */
  memberId: string | null;
  text: string;
  /** ISO 時間（專題時間：時光機快轉時呼叫端先換算好） */
  at: string;
};

const stamp = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function when(at: string): string {
  const parts = Object.fromEntries(stamp.formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  return `${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`;
}
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, " ").trim();

/**
 * 問題任務的回報與疑問（回報被質疑、沒重新回報的事件）。
 * 疑問只放改寫過的中立版本（reviews.neutral_question），不放原文、也不放是誰問的（檢查人匿名）。
 */
export type ReportHistoryEntry =
  | { kind: "report" | "rereport"; at: string; progress: number; note: string | null }
  | { kind: "question"; at: string; text: string };

/** "12/10 21:00 回報：進度 80%｜簡報大部分做完了"、"12/11 09:12 疑問：可以附上連結嗎？"（依時間排序） */
export function formatReportHistory(entries: readonly ReportHistoryEntry[]): string[] {
  return [...entries]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .flatMap((e) => {
      if (e.kind === "question") {
        const text = oneLine(e.text);
        return text ? [`${when(e.at)} 疑問：${text}`] : [];
      }
      const note = e.note ? oneLine(e.note) : "";
      const label = e.kind === "rereport" ? "重新回報" : "回報";
      return [`${when(e.at)} ${label}：進度 ${e.progress}%｜${note || "（沒有寫說明）"}`];
    });
}

/** "[12/12 14:05 品妤] 我可以幫忙做問卷" */
export function formatEventChat(
  messages: readonly EventChatMessage[],
  members: readonly { id: string; name: string }[],
): string[] {
  const nameById = new Map(members.map((m) => [m.id, m.name]));
  return messages.flatMap((m) => {
    const text = oneLine(m.text);
    if (!text) return [];
    const who = (m.memberId && nameById.get(m.memberId)) || "系統";
    return [`[${when(m.at)} ${who}] ${text}`];
  });
}
