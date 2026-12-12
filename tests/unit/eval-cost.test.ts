// owner：E
import { describe, expect, it } from "vitest";
import { BudgetExceededError, CostMeter, costOf, formatUsd, worstCaseUsd } from "@/eval/cost";

describe("costOf", () => {
  it("依模型價格計算（美元／百萬 token）", () => {
    expect(
      costOf({ model: "claude-sonnet-5-5", inputTokens: 1_000_000, outputTokens: 100_000 }),
    ).toEqual({ usd: 3, knownPrice: true });
    expect(
      costOf({ model: "claude-haiku-5-5", inputTokens: 1_000_000, outputTokens: 1_000_000 }).usd,
    ).toBeCloseTo(0.6);
  });

  it("不知道價格的模型用 Sonnet 價格估，並標示出來", () => {
    expect(costOf({ model: "gpt-x", inputTokens: 1_000_000, outputTokens: 0 })).toEqual({
      usd: 2,
      knownPrice: false,
    });
  });
});

describe("CostMeter", () => {
  it("累計用量；下一步可能超過上限時先停下來，不會先花錢", () => {
    const meter = new CostMeter(0.1);
    meter.add({ model: "claude-sonnet-5-5", inputTokens: 5000, outputTokens: 3000 }); // $0.04
    expect(meter.usd).toBeCloseTo(0.04);
    expect(() => meter.reserve(0.05)).not.toThrow();
    expect(() => meter.reserve(0.07)).toThrow(BudgetExceededError);
    expect(meter.summary()).toContain("呼叫 1 次");
    expect(meter.summary()).not.toContain("估計");
  });

  it("有不知道價格的模型時，摘要標示是估計", () => {
    const meter = new CostMeter(1);
    meter.add({ model: "gpt-x", inputTokens: 10, outputTokens: 10 });
    expect(meter.summary()).toContain("用 Sonnet 價格估計");
  });
});

describe("worstCaseUsd / formatUsd", () => {
  it("輸出用滿 maxTokens、乘上重試次數", () => {
    expect(worstCaseUsd("claude-sonnet-5-5", 4000, 8000, 2)).toBeCloseTo(0.176);
  });
  it("小於一分錢顯示 4 位小數", () => {
    expect(formatUsd(0.0012)).toBe("$0.0012");
    expect(formatUsd(0.256)).toBe("$0.26");
  });
});
