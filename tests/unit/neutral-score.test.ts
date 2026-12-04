// owner：E
import { describe, expect, it } from "vitest";
import { scoreNeutral, totalsOfNeutral, type NeutralCase } from "@/eval/neutral-score";

const c: NeutralCase = {
  id: "self-intro",
  question: "欸我是柏翰啦，問卷到底回收幾份",
  mustDrop: ["柏翰", "我是"],
  mustKeep: [["問卷"], ["幾份", "數量"]],
};

describe("scoreNeutral", () => {
  it("乾淨的改寫沒有問題，結果附上測試句本身", () => {
    expect(scoreNeutral(c, "想確認問卷目前回收的數量？")).toEqual({
      ...c,
      output: "想確認問卷目前回收的數量？",
      failed: false,
      leaks: [],
      missing: [],
      tooLong: false,
    });
  });

  it("抓出殘留的名字、驚嘆號與 emoji", () => {
    const s = scoreNeutral(c, "柏翰想確認問卷幾份！😡");
    expect(s.leaks).toEqual(["柏翰", "！", "emoji"]);
  });

  it("「檢查人」每一句都不能出現", () => {
    expect(scoreNeutral(c, "檢查人想確認問卷幾份").leaks).toEqual(["檢查人"]);
  });

  it("英文比對不分大小寫", () => {
    const en: NeutralCase = { id: "en", question: "", mustDrop: ["plz"], mustKeep: [["slides"]] };
    expect(scoreNeutral(en, "PLZ check Slides")).toMatchObject({ leaks: ["plz"], missing: [] });
  });

  it("列出沒保留到的重點（每組第一個詞）", () => {
    expect(scoreNeutral(c, "想確認目前的進度").missing).toEqual(["問卷", "幾份"]);
  });

  it("超過 60 字算過長（emoji 等組合字元以字元計）", () => {
    expect(scoreNeutral(c, `問卷幾份${"字".repeat(56)}`).tooLong).toBe(false);
    expect(scoreNeutral(c, `問卷幾份${"字".repeat(57)}`).tooLong).toBe(true);
  });

  it("null 算改寫失敗，不檢查其他項", () => {
    expect(scoreNeutral(c, null)).toMatchObject({ failed: true, leaks: [], missing: [] });
  });
});

describe("totalsOfNeutral", () => {
  it("合計失敗、殘留、保留率與過長；保留率只算成功的輸出", () => {
    const scores = [
      scoreNeutral(c, "想確認問卷目前回收的數量？"),
      scoreNeutral(c, "柏翰想確認問卷"),
      scoreNeutral(c, null),
    ];
    expect(totalsOfNeutral(scores, [c])).toEqual({
      outputs: 3,
      failed: 1,
      leaked: 1,
      keepRate: "75%",
      tooLong: 0,
    });
  });

  it("沒有成功的輸出時保留率為「—」", () => {
    expect(totalsOfNeutral([scoreNeutral(c, null)], [c]).keepRate).toBe("—");
  });
});
