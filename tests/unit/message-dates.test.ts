// owner：E
import { describe, expect, it } from "vitest";
import { parseTxt } from "@/lib/transcript/parse-txt";
import { withMessageDates } from "../../eval/message-dates";

const LINE = [
  "[LINE] 「第 4 組」的聊天記錄",
  "儲存日期：2026/12/10 22:30",
  "",
  "2026/12/07（一）",
  "下午08:00\t品妤\t線框圖我來畫，明天晚上前",
  "下午08:01\t柏翰\t[貼圖]",
  "下午08:02\t柏翰\t登入我來",
  "",
  "2026/12/10（四）",
  "下午09:00\t冠廷\t前端串接我來",
].join("\n");

function parse(text: string, maxMessages?: number) {
  const r = parseTxt(text, maxMessages ? { maxMessages } : undefined);
  if (!r.ok) throw new Error("parse failed");
  return r;
}

describe("withMessageDates", () => {
  it("每句補上自己所在的日期，略過的貼圖不影響對應", () => {
    const r = parse(LINE);
    const out = withMessageDates(LINE, r.transcript.messages, r.dropped);
    expect(out.map((m) => [m.text, m.date])).toEqual([
      ["線框圖我來畫，明天晚上前", "2026-12-07"],
      ["登入我來", "2026-12-07"],
      ["前端串接我來", "2026-12-10"],
    ]);
    expect(out.map((m) => m.idx)).toEqual([0, 1, 2]);
  });

  it("超過上限被捨棄的舊訊息也對得上", () => {
    const r = parse(LINE, 2);
    expect(r.dropped).toBe(1);
    const out = withMessageDates(LINE, r.transcript.messages, r.dropped);
    expect(out.map((m) => m.date)).toEqual(["2026-12-07", "2026-12-10"]);
  });

  it("不是 LINE 匯出檔 → 丟錯", () => {
    const text = "# 2026-12-03 討論\n20:00 品妤：大家好";
    const r = parse(text);
    expect(() => withMessageDates(text, r.transcript.messages, r.dropped)).toThrow(/LINE/);
  });
});
