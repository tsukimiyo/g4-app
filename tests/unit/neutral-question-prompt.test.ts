// owner：E
import { describe, expect, it } from "vitest";
import { buildNeutralQuestionUserMessage } from "@/lib/agent/prompts/neutral-question";

describe("buildNeutralQuestionUserMessage", () => {
  it("附上被提問的回報：任務、進度、說明", () => {
    const text = buildNeutralQuestionUserMessage("這段不一樣吧？", {
      taskTitle: "繪製流程圖",
      progress: 100,
      note: "求助流程改好了",
    });
    expect(text).toContain("任務：繪製流程圖\n進度：100%\n說明：求助流程改好了");
    expect(text).toContain("<question>\n這段不一樣吧？\n</question>");
  });

  it("回報沒寫說明時明講沒有", () => {
    const report = { taskTitle: "製作簡報", progress: 50, note: " " };
    expect(buildNeutralQuestionUserMessage("在哪？", report)).toContain("說明：（沒有寫說明）");
  });

  it("沒有回報時只放疑問", () => {
    expect(buildNeutralQuestionUserMessage("在哪？")).toBe("<question>\n在哪？\n</question>");
  });
});
