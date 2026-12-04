// 疑問改寫結果的後處理（純函式）。owner：E
// 不合格就回 null，呼叫端會改顯示原文，檢查流程不會卡住。

/** 和 lib/schemas/week2-reviews.ts 的 question 上限一致 */
export const NEUTRAL_QUESTION_MAX = 200;

const WRAPPING_QUOTES = /^[「『"“'‘]+|[」』"”'’]+$/g;

export function cleanNeutralQuestion(text: string): string | null {
  const cleaned = text.replace(/\s+/g, " ").trim().replace(WRAPPING_QUOTES, "").trim();
  if (cleaned === "" || cleaned.length > NEUTRAL_QUESTION_MAX) return null;
  return cleaned;
}
