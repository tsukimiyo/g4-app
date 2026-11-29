// 把逐字稿訊息格式化成送給 LLM 的行。owner：E
// 純函式；測試：tests/unit/format-transcript.test.ts
import type { TranscriptMessage } from "@/lib/schemas/transcript";

/**
 * "[#12 11/16 13:05 品妤] 我來整理 feedback"
 * - 對應到組員的訊息用組員名單上的名字（和 prompt 的組員名單一致，LLM 才對得上 id）
 * - 非組員（memberId 為 null）保留原本的名字並標「非組員」，當作上下文
 * - 沒有時間就省略時間；跨行內容的換行改成空白，維持一句一行
 * - 日期一律用討論日期（TranscriptMessage 沒有逐句日期，見 spec-changes「已知限制」）
 */
export function formatMessageLines(
  messages: TranscriptMessage[],
  members: { id: string; name: string }[],
  meetingDate: string,
): string[] {
  const nameById = new Map(members.map((m) => [m.id, m.name]));
  const mmdd = `${meetingDate.slice(5, 7)}/${meetingDate.slice(8, 10)}`;

  return messages.map((m) => {
    const name = (m.memberId && nameById.get(m.memberId)) || `${m.speakerRaw}（非組員）`;
    const when = m.time ? `${mmdd} ${m.time}` : mmdd;
    const text = m.text.replace(/\s*\n\s*/g, " ");
    return `[#${m.idx} ${when} ${name}] ${text}`;
  });
}
