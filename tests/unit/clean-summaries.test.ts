// owner：E
import { describe, expect, it } from "vitest";
import { cleanContributionSummaries, formatCoordinationSummary } from "@/lib/agent/clean-summaries";
import { formatEventChat, formatReportHistory } from "@/lib/agent/format-event-chat";

describe("formatCoordinationSummary", () => {
  it("三部分：問題、討論出的做法、還沒決定的事；去掉 LLM 自己加的項目符號，每部分最多 3 點", () => {
    expect(
      formatCoordinationSummary({
        problem: "家豪這週考試，測試還沒開始",
        approach: ["- 家豪 12/14 前做完", "・品妤幫忙找受試者", "", "第三點", "第四點"],
        undecided: ["結論由誰寫"],
      }),
    ).toBe(
      [
        "問題：家豪這週考試，測試還沒開始",
        "討論出的做法：",
        "・家豪 12/14 前做完",
        "・品妤幫忙找受試者",
        "・第三點",
        "還沒決定的事：",
        "・結論由誰寫",
      ].join("\n"),
    );
  });

  it("沒有的部分寫「沒有」；太長的截斷加上…；問題空白回 null", () => {
    const text = formatCoordinationSummary({
      problem: "長".repeat(60),
      approach: [],
      undecided: [" "],
    });
    const [problem, ...rest] = text!.split("\n");
    expect([...problem!]).toHaveLength(3 + 40);
    expect(problem!.endsWith("…")).toBe(true);
    expect(rest).toEqual(["討論出的做法：沒有", "還沒決定的事：沒有"]);
    expect(formatCoordinationSummary({ problem: "  ", approach: ["x"], undecided: [] })).toBeNull();
  });
});

describe("cleanContributionSummaries", () => {
  it("依名單順序、每人第一段、名單外與空白的丟掉、漏掉的人不回", () => {
    expect(
      cleanContributionSummaries(
        {
          members: [
            { memberId: "b", text: "B 完成了文獻整理。" },
            { memberId: "x", text: "外人" },
            { memberId: "a", text: "  " },
            { memberId: "a", text: "A 完成了原型。" },
            { memberId: "b", text: "第二段" },
          ],
        },
        ["a", "b", "c"],
      ),
    ).toEqual([
      { memberId: "a", text: "A 完成了原型。" },
      { memberId: "b", text: "B 完成了文獻整理。" },
    ]);
  });
});

describe("formatEventChat", () => {
  const members = [{ id: "m1", name: "品妤" }];
  it("以台北時間顯示，換行變空白，非組員顯示「系統」，空訊息略過", () => {
    expect(
      formatEventChat(
        [
          { memberId: "m1", text: "我可以\n幫忙", at: "2026-12-12T05:05:00Z" },
          { memberId: null, text: "事件轉成紅色", at: "2026-12-12T15:59:00+08:00" },
          { memberId: "m1", text: "  ", at: "2026-12-12T16:00:00+08:00" },
        ],
        members,
      ),
    ).toEqual(["[12/12 13:05 品妤] 我可以 幫忙", "[12/12 15:59 系統] 事件轉成紅色"]);
  });

  it("午夜顯示 00 而不是 24", () => {
    expect(
      formatEventChat([{ memberId: "m1", text: "晚安", at: "2026-12-12T16:00:00Z" }], members),
    ).toEqual(["[12/13 00:00 品妤] 晚安"]);
  });
});

describe("formatReportHistory", () => {
  it("依時間排序；回報寫進度與說明，疑問只寫內容（不寫是誰問的）", () => {
    expect(
      formatReportHistory([
        { kind: "question", at: "2026-12-10T01:10:00Z", text: "可以附上\n連結嗎？" },
        { kind: "report", at: "2026-12-09T13:00:00Z", progress: 75, note: "大部分做完了" },
        { kind: "rereport", at: "2026-12-10T12:40:00Z", progress: 75, note: null },
        { kind: "question", at: "2026-12-11T00:00:00Z", text: "  " },
      ]),
    ).toEqual([
      "12/09 21:00 回報：進度 75%｜大部分做完了",
      "12/10 09:10 疑問：可以附上 連結嗎？",
      "12/10 20:40 重新回報：進度 75%｜（沒有寫說明）",
    ]);
  });
});
