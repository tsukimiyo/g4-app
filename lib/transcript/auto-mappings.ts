// W2：發言者是否全部「確定」對應，可以不經人確認直接寫入。owner：D
// 純函式。測試：tests/unit/auto-mappings.test.ts
import type { SpeakerSuggestion } from "./match-speakers";

/** 人確認過的對應（alias，含標為非組員）與名字完全相同才算確定；包含、編輯距離只是猜測 */
const CERTAIN = new Set<SpeakerSuggestion["matchedBy"]>(["alias", "exact"]);

/**
 * 全部確定且有討論日期 → 回傳可直接寫入的 mappings（格式同 SpeakerMappingInput.mappings）；
 * 否則回 null，前端照 Week 1 走發言者對應頁。
 * - 沒有任何發言者 → null（不太可能，parseTxt 會先擋）
 * - 至少要有一位發言者對應到組員，全部標為非組員時 AI 無從分工 → null
 */
export function autoMappings(
  suggestions: readonly SpeakerSuggestion[],
  meetingDate: string | null,
): { speakerRaw: string; memberId: string | null }[] | null {
  if (meetingDate === null || suggestions.length === 0) return null;
  if (!suggestions.every((s) => CERTAIN.has(s.matchedBy))) return null;
  if (!suggestions.some((s) => s.suggestedMemberId !== null)) return null;
  return suggestions.map((s) => ({ speakerRaw: s.speakerRaw, memberId: s.suggestedMemberId }));
}
