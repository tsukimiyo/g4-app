// owner：E
import { describe, expect, it } from "vitest";
import { CHUNK_OVERLAP, chunkMessages, estimateTokens } from "@/lib/transcript/chunk";
import type { TranscriptMessage } from "@/lib/schemas/transcript";

/** 每句的花費 = 8（固定）+ 名字 + 內容；名字「品妤」= 2，內容 n 個中文字 = n */
const msg = (idx: number, time: string | null, chars = 10): TranscriptMessage => ({
  idx,
  time,
  speakerRaw: "品妤",
  memberId: null,
  text: "字".repeat(chars),
});
const COST = 8 + 2 + 10; // msg() 預設一句 20 tokens

/** 從 13:00 起每分鐘一句 */
const minuteBy = (n: number, startMin = 13 * 60): TranscriptMessage[] =>
  Array.from({ length: n }, (_, i) => {
    const t = startMin + i;
    return msg(
      i,
      `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`,
    );
  });

const tokens = (chunk: TranscriptMessage[]) =>
  chunk.reduce((sum, m) => sum + 8 + estimateTokens(m.speakerRaw) + estimateTokens(m.text), 0);

/** 每一句至少出現在一塊、各塊照順序、塊與塊之間沒有漏掉 */
function expectCoversInOrder(chunks: TranscriptMessage[][], messages: TranscriptMessage[]) {
  const seen = new Set(chunks.flat().map((m) => m.idx));
  expect(seen.size).toBe(messages.length);
  for (let i = 1; i < chunks.length; i++) {
    const prevLast = chunks[i - 1]!.at(-1)!.idx;
    const first = chunks[i]![0]!.idx;
    expect(first).toBeLessThanOrEqual(prevLast + 1); // 沒有缺口
    expect(chunks[i]!.at(-1)!.idx).toBeGreaterThan(prevLast); // 每塊都有新訊息
  }
}

describe("estimateTokens", () => {
  it("中文一字 1 token，ASCII 四字 1 token（無條件進位）", () => {
    expect(estimateTokens("我來整理")).toBe(4);
    expect(estimateTokens("feedback")).toBe(2);
    expect(estimateTokens("ppt")).toBe(1);
    expect(estimateTokens("做 ppt")).toBe(1 + 1);
    expect(estimateTokens("")).toBe(0);
  });
});

describe("chunkMessages", () => {
  it("空陣列回傳 []", () => {
    expect(chunkMessages([])).toEqual([]);
  });

  it("放得下就只有一塊，內容不變", () => {
    const messages = minuteBy(10);
    expect(chunkMessages(messages)).toEqual([messages]);
    expect(chunkMessages(messages, 10 * COST)).toEqual([messages]);
  });

  it("超過就切成多塊，每塊不超過預算，全部涵蓋且照順序", () => {
    const messages = minuteBy(100);
    const chunks = chunkMessages(messages, 20 * COST);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(tokens(chunk)).toBeLessThanOrEqual(20 * COST);
    expectCoversInOrder(chunks, messages);
  });

  it("idx 維持原本的編號，訊息物件不被改動", () => {
    const messages = minuteBy(50);
    const chunks = chunkMessages(messages, 10 * COST);
    for (const chunk of chunks) for (const m of chunk) expect(m).toBe(messages[m.idx]);
  });

  it(`下一塊開頭重複上一塊最後 ${CHUNK_OVERLAP} 句`, () => {
    // 預算 50 句，10% = 5 句，剛好放得下完整的重疊
    const messages = minuteBy(80);
    const [a, b] = chunkMessages(messages, 50 * COST);
    expect(b!.slice(0, CHUNK_OVERLAP)).toEqual(a!.slice(-CHUNK_OVERLAP));
    expect(b![CHUNK_OVERLAP]).toBe(messages[a!.at(-1)!.idx + 1]);
  });

  it("重疊最多占預算 10%", () => {
    const messages = minuteBy(60);
    // 預算 30 句 → 重疊最多 3 句（60 tokens）
    const [a, b] = chunkMessages(messages, 30 * COST);
    const overlap = b!.filter((m) => a!.includes(m));
    expect(overlap.length).toBe(3);
  });

  it("切在最後 30% 裡停頓最久的地方（兩個時段之間）", () => {
    // 前 17 句 13:00 起每分鐘一句，之後隔 2 小時再繼續
    const first = minuteBy(17);
    const second = minuteBy(13, 15 * 60).map((m, i) => ({ ...m, idx: 17 + i }));
    const messages = [...first, ...second];
    const [a] = chunkMessages(messages, 20 * COST);
    expect(a!.at(-1)!.idx).toBe(16);
  });

  it("停頓在最後 30% 之外就不理它，照樣塞滿", () => {
    // 第 5 句之後隔很久，但離切點太遠
    const messages = minuteBy(30).map((m, i) =>
      i >= 5 ? { ...m, time: `15:${String(i).padStart(2, "0")}` } : m,
    );
    const [a] = chunkMessages(messages, 20 * COST);
    expect(a!.length).toBe(20);
  });

  it("時間倒退當作隔天，是停頓很久的地方", () => {
    // 23:41–23:57 共 17 句，隔天 09:00 起繼續
    const night = minuteBy(17, 23 * 60 + 41);
    const morning = minuteBy(13, 9 * 60).map((m, i) => ({ ...m, idx: 17 + i }));
    const [a] = chunkMessages([...night, ...morning], 20 * COST);
    expect(a!.at(-1)!.idx).toBe(16);
  });

  it("沒有時間也能切", () => {
    const messages = Array.from({ length: 50 }, (_, i) => msg(i, null));
    const chunks = chunkMessages(messages, 20 * COST);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(tokens(chunk)).toBeLessThanOrEqual(20 * COST);
    expectCoversInOrder(chunks, messages);
  });

  it("單一句超過預算就自己一塊，不截斷，也不被重疊重複", () => {
    const messages = [
      msg(0, "13:00"),
      msg(1, "13:01"),
      msg(2, "13:02", 500),
      msg(3, "13:03"),
      msg(4, "13:04"),
    ];
    const chunks = chunkMessages(messages, 5 * COST);
    expectCoversInOrder(chunks, messages);
    const withHuge = chunks.filter((c) => c.some((m) => m.idx === 2));
    expect(withHuge).toEqual([[messages[2]]]);
    expect(withHuge[0]![0]!.text).toHaveLength(500);
  });

  it("每句都超過預算時一句一塊，不會原地打轉", () => {
    const messages = Array.from({ length: 5 }, (_, i) => msg(i, null, 100));
    const chunks = chunkMessages(messages, 50);
    expect(chunks).toEqual(messages.map((m) => [m]));
  });
});
