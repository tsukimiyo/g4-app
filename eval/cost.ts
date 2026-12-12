// eval 的 API 費用：每次呼叫依 token 算錢，超過上限就停。owner：E
// 純函式；測試：tests/unit/eval-cost.test.ts
//
// 價格（美元／百萬 token，2026-11 Anthropic 官方價格）。OpenAI 等其他模型不知道價格，用 Sonnet 的價格估，報表會標「估計」。
// 費用只是估計：以實際帳單為準。

export const PRICES_PER_MTOK: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};
const FALLBACK_PRICE = PRICES_PER_MTOK["claude-sonnet-5-5"]!;

export type Usage = { model: string; inputTokens: number; outputTokens: number };

export function costOf(u: Usage): { usd: number; knownPrice: boolean } {
  const price = PRICES_PER_MTOK[u.model];
  const p = price ?? FALLBACK_PRICE;
  return {
    usd: (u.inputTokens * p.input + u.outputTokens * p.output) / 1_000_000,
    knownPrice: price !== undefined,
  };
}

export function formatUsd(usd: number): string {
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`;
}

export class BudgetExceededError extends Error {}

/** 累計這次 eval 花了多少；每次呼叫 LLM 前用 reserve() 確認「最壞情況」也不會超過上限 */
export class CostMeter {
  calls = 0;
  inputTokens = 0;
  outputTokens = 0;
  usd = 0;
  allKnownPrices = true;

  constructor(readonly budgetUsd: number) {}

  add(u: Usage): void {
    const c = costOf(u);
    this.calls += 1;
    this.inputTokens += u.inputTokens;
    this.outputTokens += u.outputTokens;
    this.usd += c.usd;
    if (!c.knownPrice) this.allKnownPrices = false;
  }

  /** 下一步最多可能花 worstUsd；加上去會超過上限就丟 BudgetExceededError（還沒呼叫，不會花錢） */
  reserve(worstUsd: number): void {
    if (this.usd + worstUsd > this.budgetUsd) {
      throw new BudgetExceededError(
        `已經花了 ${formatUsd(this.usd)}，下一個案例最多可能再花 ${formatUsd(worstUsd)}，會超過上限 ${formatUsd(this.budgetUsd)}，先停下來`,
      );
    }
  }

  summary(): string {
    const est = this.allKnownPrices ? "" : "（模型價格不明，用 Sonnet 價格估計）";
    return `呼叫 ${this.calls} 次｜輸入 ${this.inputTokens.toLocaleString()} token｜輸出 ${this.outputTokens.toLocaleString()} token｜約 ${formatUsd(this.usd)}${est}`;
  }
}

/** 一次呼叫最壞的費用：輸入估計 token 數 + 輸出用滿 maxTokens，乘上最多呼叫次數（重試） */
export function worstCaseUsd(
  model: string,
  inputTokens: number,
  maxOutputTokens: number,
  attempts: number,
): number {
  return costOf({ model, inputTokens, outputTokens: maxOutputTokens }).usd * attempts;
}
