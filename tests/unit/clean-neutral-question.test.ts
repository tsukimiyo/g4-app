// owner：E
import { describe, expect, it } from "vitest";
import { cleanNeutralQuestion, NEUTRAL_QUESTION_MAX } from "@/lib/agent/clean-neutral-question";

describe("cleanNeutralQuestion", () => {
  it("保留正常的改寫結果", () => {
    expect(cleanNeutralQuestion("想確認問卷目前回收了幾份？")).toBe("想確認問卷目前回收了幾份？");
  });

  it("去掉前後空白與多餘換行", () => {
    expect(cleanNeutralQuestion("  想確認進度。\n\n可以補充截圖嗎？ ")).toBe(
      "想確認進度。 可以補充截圖嗎？",
    );
  });

  it("去掉包住整句的引號", () => {
    expect(cleanNeutralQuestion("「想請你補充成果連結」")).toBe("想請你補充成果連結");
    expect(cleanNeutralQuestion('"想請你補充成果連結"')).toBe("想請你補充成果連結");
  });

  it("空字串回 null", () => {
    expect(cleanNeutralQuestion("   ")).toBeNull();
    expect(cleanNeutralQuestion("「」")).toBeNull();
  });

  it("超過上限回 null", () => {
    expect(cleanNeutralQuestion("問".repeat(NEUTRAL_QUESTION_MAX + 1))).toBeNull();
    expect(cleanNeutralQuestion("問".repeat(NEUTRAL_QUESTION_MAX))).toHaveLength(NEUTRAL_QUESTION_MAX);
  });
});
