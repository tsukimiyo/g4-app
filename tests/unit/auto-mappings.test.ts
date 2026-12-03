import { describe, expect, it } from "vitest";
import { autoMappings } from "@/lib/transcript/auto-mappings";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("autoMappings", () => {
  it("全部是 alias 或完全相同、有日期 → 直接回傳對應", () => {
    expect(
      autoMappings(
        [
          { speakerRaw: "小明", suggestedMemberId: A, matchedBy: "exact" },
          { speakerRaw: "阿華", suggestedMemberId: B, matchedBy: "alias" },
          { speakerRaw: "助教", suggestedMemberId: null, matchedBy: "alias" },
        ],
        "2026-12-03",
      ),
    ).toEqual([
      { speakerRaw: "小明", memberId: A },
      { speakerRaw: "阿華", memberId: B },
      { speakerRaw: "助教", memberId: null },
    ]);
  });

  it("有模糊配對（包含、編輯距離）→ 要人確認", () => {
    expect(
      autoMappings(
        [
          { speakerRaw: "小明", suggestedMemberId: A, matchedBy: "exact" },
          { speakerRaw: "品妤", suggestedMemberId: B, matchedBy: "contains" },
        ],
        "2026-12-03",
      ),
    ).toBeNull();
    expect(
      autoMappings(
        [{ speakerRaw: "品瑜", suggestedMemberId: B, matchedBy: "edit_distance" }],
        "2026-12-03",
      ),
    ).toBeNull();
  });

  it("有配對不到的發言者 → 要人確認", () => {
    expect(
      autoMappings(
        [
          { speakerRaw: "小明", suggestedMemberId: A, matchedBy: "exact" },
          { speakerRaw: "路人", suggestedMemberId: null, matchedBy: "none" },
        ],
        "2026-12-03",
      ),
    ).toBeNull();
  });

  it("逐字稿沒寫日期 → 要人補日期", () => {
    expect(
      autoMappings([{ speakerRaw: "小明", suggestedMemberId: A, matchedBy: "exact" }], null),
    ).toBeNull();
  });

  it("全部標為非組員或沒有發言者 → 不自動", () => {
    expect(
      autoMappings(
        [{ speakerRaw: "助教", suggestedMemberId: null, matchedBy: "alias" }],
        "2026-12-03",
      ),
    ).toBeNull();
    expect(autoMappings([], "2026-12-03")).toBeNull();
  });
});
