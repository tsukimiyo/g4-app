// 檢查上傳者送來的發言者對應。owner：D
// 純函式，由 PUT /api/imports/[iid]/speakers 呼叫。測試：tests/unit/check-mappings.test.ts
import type { SpeakerMappingInput } from "@/lib/schemas/api";

/**
 * 回傳第一個問題的中文訊息；沒問題回 null。
 * - meetingDate 要是真的存在的日期（schema 只檢查 YYYY-MM-DD 格式，2026-02-30 也會過）
 * - 每位發言者剛好出現一次：不能重複、不能有逐字稿裡沒有的名字、不能漏掉
 *   （漏掉的話那個人的發言會默默變成「非組員」，所以要上傳者明確選）
 * - memberId 不是 null 時，必須是這個專題的組員
 * - 允許兩個名字對應到同一位組員（例如「Amy」和「品妤」是同一個人）
 */
export function checkMappings(
  input: SpeakerMappingInput,
  speakers: string[],
  memberIds: string[],
): string | null {
  if (!isRealDate(input.meetingDate)) return "討論日期不存在";

  const expected = new Set(speakers);
  const members = new Set(memberIds);
  const seen = new Set<string>();

  for (const { speakerRaw, memberId } of input.mappings) {
    if (seen.has(speakerRaw)) return `發言者「${speakerRaw}」重複出現`;
    seen.add(speakerRaw);
    if (!expected.has(speakerRaw)) return `發言者「${speakerRaw}」不在這份逐字稿裡`;
    if (memberId !== null && !members.has(memberId)) return "只能對應到這個專題的組員";
  }

  const missing = speakers.filter((s) => !seen.has(s));
  if (missing.length > 0) return `還有發言者沒有選擇：${missing.join("、")}`;

  return null;
}

function isRealDate(ymd: string): boolean {
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(ymd);
}
