// owner：E
import { describe, expect, it } from "vitest";
import { formatMessageLines } from "@/lib/agent/format-transcript";
import type { TranscriptMessage } from "@/lib/schemas/transcript";

const A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const members = [{ id: A, name: "品妤" }];

const msg = (o: Partial<TranscriptMessage>): TranscriptMessage => ({
  idx: 0,
  time: "13:05",
  speakerRaw: "Pinyu",
  memberId: A,
  text: "我來整理 feedback",
  ...o,
});

describe("formatMessageLines", () => {
  it("組員用名單上的名字", () => {
    expect(formatMessageLines([msg({ idx: 12 })], members, "2026-11-16")).toEqual([
      "[#12 11/16 13:05 品妤] 我來整理 feedback",
    ]);
  });

  it("非組員保留原本名字並標示", () => {
    const [line] = formatMessageLines(
      [msg({ memberId: null, speakerRaw: "助教" })],
      members,
      "2026-11-16",
    );
    expect(line).toBe("[#0 11/16 13:05 助教（非組員）] 我來整理 feedback");
  });

  it("訊息有自己的日期（聊天室匯入）就用它，沒有的用討論日期", () => {
    const lines = formatMessageLines(
      [msg({ idx: 0, date: "2026-11-14" }), msg({ idx: 1, time: null, date: "2026-11-15" }), msg({ idx: 2 })],
      members,
      "2026-11-16",
    );
    expect(lines).toEqual([
      "[#0 11/14 13:05 品妤] 我來整理 feedback",
      "[#1 11/15 品妤] 我來整理 feedback",
      "[#2 11/16 13:05 品妤] 我來整理 feedback",
    ]);
  });

  it("沒有時間就只寫日期", () => {
    const [line] = formatMessageLines([msg({ time: null })], members, "2026-11-16");
    expect(line).toBe("[#0 11/16 品妤] 我來整理 feedback");
  });

  it("跨行內容合併成一行", () => {
    const [line] = formatMessageLines(
      [msg({ text: "參考資料\nhttps://example.com" })],
      members,
      "2026-11-16",
    );
    expect(line).toBe("[#0 11/16 13:05 品妤] 參考資料 https://example.com");
  });
});
