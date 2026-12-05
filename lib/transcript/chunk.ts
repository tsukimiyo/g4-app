// 長逐字稿切塊（12/2–12/6）。owner：E
// 純函式；測試：tests/unit/chunk.test.ts
import type { TranscriptMessage } from "@/lib/schemas/transcript";

/** 每句除了名字與內容之外的固定花費："[#123 11/16 13:05 " 與 "] "、換行 */
const LINE_OVERHEAD_TOKENS = 8;

/** 下一塊開頭最多重複上一塊的最後幾句，當作上下文 */
export const CHUNK_OVERLAP = 5;

/** 重疊的部分最多占一塊預算的比例（避免重複一句超長的訊息） */
const OVERLAP_BUDGET_RATIO = 0.1;

/** 只在一塊的最後這個比例裡找切點：盡量把塊塞滿，又能挑停頓最久的地方切 */
const CUT_WINDOW_RATIO = 0.3;

const MINUTES_PER_DAY = 24 * 60;

/**
 * 粗估 token 數，寧可高估：中文等非 ASCII 字元 1 字算 1 token，ASCII 4 字算 1 token。
 */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.codePointAt(0)! <= 0x7f) ascii++;
    else other++;
  }
  return other + Math.ceil(ascii / 4);
}

function messageTokens(m: TranscriptMessage): number {
  return LINE_OVERHEAD_TOKENS + estimateTokens(m.speakerRaw) + estimateTokens(m.text);
}

function toMinutes(hm: string | null): number | null {
  if (!hm) return null;
  const [h, m] = hm.split(":").map(Number);
  return h! * 60 + m!;
}

/**
 * 兩句之間停了幾分鐘。時間倒退（23:50 → 09:00）當作隔天；
 * 任一句沒有時間就當作 0，不在那裡優先切。
 */
function gapMinutes(prev: TranscriptMessage, next: TranscriptMessage): number {
  const a = toMinutes(prev.time);
  const b = toMinutes(next.time);
  if (a === null || b === null) return 0;
  return b >= a ? b - a : b - a + MINUTES_PER_DAY;
}

/**
 * 依時段把訊息切成數塊，每塊約 maxTokens；塊與塊之間保留幾句重疊當作上下文。
 *
 * - 放得下就回傳一塊（`[messages]`）；空陣列回傳 `[]`
 * - 每塊先盡量塞到 maxTokens，再從這塊最後 30% 裡挑「和上一句間隔最久」的地方切
 *   （討論常分好幾個時段，切在時段之間比較不會把一段對話拆開）；一樣久就切在後面
 * - 下一塊開頭重複上一塊最後 CHUNK_OVERLAP 句（最多占預算 10%）
 * - 單一句就超過 maxTokens 時自己一塊，不截斷、不丟掉
 * - 不改動訊息本身：idx 維持原本的編號，各塊的 evidence 可以直接對回原逐字稿；
 *   因為有重疊，合併時同一句可能出現在兩塊
 */
export function chunkMessages(
  messages: TranscriptMessage[],
  maxTokens = 30_000,
): TranscriptMessage[][] {
  const n = messages.length;
  if (n === 0) return [];

  const cost = messages.map(messageTokens);
  const chunks: TranscriptMessage[][] = [];
  let start = 0;
  /** 第一句還沒出現在任何一塊的訊息；start 到 fresh 之前是重疊 */
  let fresh = 0;

  while (start < n) {
    // 盡量塞滿；至少放到第一句新訊息，確保一定會前進
    let end = start;
    let used = 0;
    while (end < n && (end <= fresh || used + cost[end]! <= maxTokens)) {
      used += cost[end]!;
      end++;
    }

    if (end === n) {
      chunks.push(messages.slice(start, n));
      break;
    }

    // 切點 cut：這塊是 [start, cut)，至少含一句新訊息；下一塊從 cut 之前的重疊開始
    const earliest = Math.max(fresh + 1, end - Math.floor((end - start) * CUT_WINDOW_RATIO));
    let cut = end;
    let bestGap = gapMinutes(messages[end - 1]!, messages[end]!);
    for (let c = end - 1; c >= earliest; c--) {
      const gap = gapMinutes(messages[c - 1]!, messages[c]!);
      if (gap > bestGap) {
        bestGap = gap;
        cut = c;
      }
    }
    chunks.push(messages.slice(start, cut));

    // 往回取重疊的句子，不能回到這塊的開頭（否則可能原地打轉）
    let next = cut;
    let overlapTokens = 0;
    while (
      cut - next < CHUNK_OVERLAP &&
      next - 1 > start &&
      overlapTokens + cost[next - 1]! <= maxTokens * OVERLAP_BUDGET_RATIO
    ) {
      next--;
      overlapTokens += cost[next]!;
    }
    // 加上重疊就放不下下一句新訊息時，寧可不重疊，也不要超出預算
    if (overlapTokens + cost[cut]! > maxTokens) next = cut;
    start = next;
    fresh = cut;
  }

  return chunks;
}
