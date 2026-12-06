// owner：D
import { describe, expect, it } from "vitest";
import { TranscriptMessage } from "@/lib/schemas/transcript";
import { chatToTranscript } from "@/lib/transcript/chat-to-transcript";
import { MAX_MESSAGES } from "@/lib/transcript/parse-txt";

const A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const B = "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const members = [
  { id: A, displayName: "品妤" },
  { id: B, displayName: "一個名字非常非常非常非常非常非常長的組員" },
];
const at = (iso: string, senderId = A, content = "我來做") => ({ senderId, content, createdAt: iso });

describe("chatToTranscript", () => {
  it("沒有訊息回 null", () => {
    expect(chatToTranscript([], members)).toBeNull();
  });

  it("每句帶 Asia/Taipei 的日期與時間，討論日期 = 最後一句的日期", () => {
    const t = chatToTranscript(
      [at("2026-12-05T15:30:00Z"), at("2026-12-06T16:05:00.123456+00:00", B, "  好  ")],
      members,
    )!;
    expect(t.messages).toEqual([
      { idx: 0, time: "23:30", speakerRaw: "品妤", memberId: A, text: "我來做", date: "2026-12-05" },
      { idx: 1, time: "00:05", speakerRaw: members[1]!.displayName.slice(0, 20), memberId: B, text: "好", date: "2026-12-07" },
    ]);
    expect(t.meetingDate).toBe("2026-12-07");
    expect(t.until).toBe("2026-12-06T16:05:00.123456+00:00");
    expect(t.dropped).toBe(0);
    for (const m of t.messages) TranscriptMessage.parse(m);
  });

  it("發言者去重、依第一次出現順序，memberId 直接帶入", () => {
    const t = chatToTranscript(
      [at("2026-12-05T01:00:00Z", B), at("2026-12-05T02:00:00Z", A), at("2026-12-05T03:00:00Z", B)],
      members,
    )!;
    expect(t.speakers.map((s) => s.memberId)).toEqual([B, A]);
  });

  it("超過上限只保留最新的訊息，idx 從 0 重新編號", () => {
    const many = Array.from({ length: MAX_MESSAGES + 5 }, (_, i) =>
      at(new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), A, `第 ${i} 則`),
    );
    const t = chatToTranscript(many, members)!;
    expect(t.messages).toHaveLength(MAX_MESSAGES);
    expect(t.dropped).toBe(5);
    expect(t.messages[0]).toMatchObject({ idx: 0, text: "第 5 則" });
    expect(t.until).toBe(many.at(-1)!.createdAt);
  });

  it("找不到發言者（已離開）用「組員」", () => {
    const t = chatToTranscript([at("2026-12-05T01:00:00Z", "00000000-0000-4000-8000-000000000000")], members)!;
    expect(t.messages[0]!.speakerRaw).toBe("組員");
  });
});
