// owner：D
import { describe, expect, it } from "vitest";
import { checkMappings } from "@/lib/transcript/check-mappings";
import mock from "@/mocks/members.json";

const [m1, m2] = mock.members.map((m) => m.id) as [string, string];
const memberIds = [m1, m2];
const speakers = ["品妤", "柏翰", "教授"];
const valid = {
  meetingDate: "2026-11-16",
  mappings: [
    { speakerRaw: "品妤", memberId: m1 },
    { speakerRaw: "柏翰", memberId: m2 },
    { speakerRaw: "教授", memberId: null },
  ],
};

describe("checkMappings", () => {
  it("每位發言者剛好一次、日期存在 → null", () => {
    expect(checkMappings(valid, speakers, memberIds)).toBeNull();
  });
  it("兩個名字對應到同一位組員可以", () => {
    const input = {
      ...valid,
      mappings: valid.mappings.map((m) => (m.speakerRaw === "柏翰" ? { ...m, memberId: m1 } : m)),
    };
    expect(checkMappings(input, speakers, memberIds)).toBeNull();
  });
  it("不存在的日期", () => {
    expect(checkMappings({ ...valid, meetingDate: "2026-02-30" }, speakers, memberIds)).toBe(
      "討論日期不存在",
    );
  });
  it("同一位發言者出現兩次", () => {
    const input = { ...valid, mappings: [...valid.mappings, { speakerRaw: "品妤", memberId: m2 }] };
    expect(checkMappings(input, speakers, memberIds)).toContain("重複");
  });
  it("逐字稿裡沒有的名字", () => {
    const input = {
      ...valid,
      mappings: [...valid.mappings, { speakerRaw: "助教", memberId: null }],
    };
    expect(checkMappings(input, speakers, memberIds)).toContain("「助教」不在這份逐字稿裡");
  });
  it("漏掉的發言者全部列出", () => {
    const input = { ...valid, mappings: valid.mappings.slice(0, 1) };
    expect(checkMappings(input, speakers, memberIds)).toBe("還有發言者沒有選擇：柏翰、教授");
  });
  it("對應到別的專題的組員", () => {
    const input = {
      ...valid,
      mappings: valid.mappings.map((m, i) =>
        i === 0 ? { ...m, memberId: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d" } : m,
      ),
    };
    expect(checkMappings(input, speakers, memberIds)).toBe("只能對應到這個專題的組員");
  });
});
