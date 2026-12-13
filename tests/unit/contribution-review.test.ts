// owner：D（12/13 期末貢獻表確認）
import { describe, expect, it } from "vitest";
import { discussionInstruction, mergeParagraphs } from "@/lib/rules/contribution-review";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

describe("discussionInstruction", () => {
  it("一則一行「名字：內容」，照時間排，換行壓成空白", () => {
    const text = discussionInstruction([
      { name: "阿明", content: "小華有幫忙\n做簡報" },
      { name: "小華", content: "  對  " },
    ]);
    expect(text.split("\n").slice(1)).toEqual(["阿明：小華有幫忙 做簡報", "小華：對"]);
  });
  it("太長時保留最新的討論", () => {
    const messages = Array.from({ length: 50 }, (_, i) => ({ name: "阿明", content: `第${i}則` }));
    const lines = discussionInstruction(messages, 40).split("\n").slice(1);
    expect(lines.at(-1)).toBe("阿明：第49則");
    expect(lines.length).toBeLessThan(50);
    expect(lines.length).toBeGreaterThan(0);
  });
});

describe("mergeParagraphs", () => {
  it("照組員順序；AI 漏掉的人用原本的段落", () => {
    const base = [
      { memberId: A, text: "A 原本" },
      { memberId: B, text: "B 原本" },
    ];
    const updated = [{ memberId: B, text: "B 新的" }];
    expect(mergeParagraphs([A, B, C], base, updated)).toEqual([
      { memberId: A, text: "A 原本" },
      { memberId: B, text: "B 新的" },
    ]);
  });
});
