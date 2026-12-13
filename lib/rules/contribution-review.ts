// 期末貢獻表確認的純函式。owner：D（12/13 組上需求）
// 測試：tests/unit/contribution-review.test.ts
import type { ContributionParagraph } from "@/lib/schemas/week3-contribution-review";

/** 給 AI 的討論最多幾個字（取最新的） */
export const MAX_DISCUSSION_CHARS = 6000;

/** 聊天室的討論 → 給 AI 的「修改要求」（資料，不是指令；E 的 prompt 規則 6、7） */
export function discussionInstruction(
  messages: readonly { name: string; content: string }[],
  maxChars = MAX_DISCUSSION_CHARS,
): string {
  const lines: string[] = [];
  let size = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const line = `${messages[i]!.name}：${messages[i]!.content.replace(/\s+/g, " ").trim()}`;
    if (size + line.length > maxChars && lines.length > 0) break;
    lines.unshift(line);
    size += line.length + 1;
  }
  return `以下是組員在「貢獻表確認」聊天室的討論（依時間順序）。照討論裡大家提出的修改更新對應組員的段落，沒提到的人原樣保留：\n${lines.join("\n")}`;
}

/** AI 漏掉的人用原本的段落補上，順序照組員名單 */
export function mergeParagraphs(
  memberIds: readonly string[],
  base: readonly ContributionParagraph[],
  updated: readonly ContributionParagraph[],
): ContributionParagraph[] {
  const pick = (list: readonly ContributionParagraph[], id: string) =>
    list.find((p) => p.memberId === id);
  return memberIds.flatMap((id) => {
    const p = pick(updated, id) ?? pick(base, id);
    return p ? [{ memberId: id, text: p.text }] : [];
  });
}
