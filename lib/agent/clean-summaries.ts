// 協調摘要、期末貢獻整理：LLM 輸出的整理。owner：E
// 純函式；測試：tests/unit/clean-summaries.test.ts
import type { LlmContributionSummaries } from "@/lib/agent/schemas/contribution-summary";
import type { LlmCoordinationSummary } from "@/lib/agent/schemas/coordination-summary";

export const SUMMARY_PROBLEM_MAX = 40;
export const SUMMARY_POINT_MAX = 40;
export const SUMMARY_POINTS = 3;
/** 摘要文字的三個標題（eval 用來分段） */
export const SUMMARY_LABELS = {
  problem: "問題：",
  approach: "討論出的做法：",
  undecided: "還沒決定的事：",
} as const;
export const CONTRIBUTION_TEXT_MAX = 150;

function clip(s: string, max: number): string {
  const chars = [...s.replace(/\s*\n\s*/g, " ").trim()];
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("")}…`;
}

/**
 * events.ai_summary 存的文字（三部分）：
 *   問題：…
 *   討論出的做法：      （沒有就寫在同一行「沒有」）
 *   ・…
 *   還沒決定的事：
 *   ・…
 * 問題是空的回 null。
 */
export function formatCoordinationSummary(output: LlmCoordinationSummary): string | null {
  const problem = clip(output.problem, SUMMARY_PROBLEM_MAX);
  if (!problem) return null;
  const items = (list: string[]) =>
    list
      .map((p) => clip(p.replace(/^[・•\-*]\s*/, ""), SUMMARY_POINT_MAX))
      .filter(Boolean)
      .slice(0, SUMMARY_POINTS);
  const section = (label: string, list: string[]) => {
    const kept = items(list);
    return kept.length ? [label, ...kept.map((p) => `・${p}`)] : [`${label}沒有`];
  };
  return [
    `${SUMMARY_LABELS.problem}${problem}`,
    ...section(SUMMARY_LABELS.approach, output.approach),
    ...section(SUMMARY_LABELS.undecided, output.undecided),
  ].join("\n");
}

/**
 * 每位組員一段：只留名單上的人、每人第一段、超過長度截斷；名單上的人沒寫到就不回（呼叫端顯示「還沒有整理」）。
 * 回傳順序跟名單一樣。
 */
export function cleanContributionSummaries(
  output: LlmContributionSummaries,
  memberIds: readonly string[],
): { memberId: string; text: string }[] {
  const byId = new Map<string, string>();
  for (const m of output.members) {
    const text = clip(m.text, CONTRIBUTION_TEXT_MAX);
    if (text && memberIds.includes(m.memberId) && !byId.has(m.memberId)) byId.set(m.memberId, text);
  }
  return memberIds.flatMap((id) => {
    const text = byId.get(id);
    return text ? [{ memberId: id, text }] : [];
  });
}
