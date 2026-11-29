// owner：E
import { describe, expect, it } from "vitest";
import { demoCacheKey, describeMembers, remapCachedOutput } from "@/lib/agent/demo-cache";
import type { LlmDivisionOutput } from "@/lib/agent/schemas/extract-division";
import type { TranscriptMessage } from "@/lib/schemas/transcript";

const OLD_A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const OLD_B = "0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d";
const NEW_A = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const NEW_B = "1e2d3c4b-5a69-4788-9a0b-c1d2e3f4a5b6";

const msg = (idx: number, speakerRaw: string, memberId: string | null): TranscriptMessage => ({
  idx,
  time: "20:00",
  speakerRaw,
  memberId,
  text: `第 ${idx} 句`,
});

const output: LlmDivisionOutput = {
  tasks: [
    {
      title: "流程圖",
      owners: [
        { memberId: OLD_A, part: null },
        { memberId: OLD_B, part: null },
      ],
      deadline: null,
      deadlineText: null,
      evidence: [0],
      confidence: "high",
    },
  ],
  unassignedMembers: [],
  openQuestions: [],
};

describe("demoCacheKey", () => {
  it("和組員 id 無關（每次 demo 都是新專題）", () => {
    const a = [msg(0, "品妤", OLD_A)];
    const b = [msg(0, "品妤", NEW_A)];
    expect(demoCacheKey(a, "2026-11-30")).toBe(demoCacheKey(b, "2026-11-30"));
  });

  it("內容或討論日期不同 → key 不同", () => {
    const a = [msg(0, "品妤", null)];
    expect(demoCacheKey(a, "2026-11-30")).not.toBe(demoCacheKey(a, "2026-12-01"));
    expect(demoCacheKey(a, "2026-11-30")).not.toBe(
      demoCacheKey([{ ...a[0]!, text: "別的" }], "2026-11-30"),
    );
  });
});

describe("remapCachedOutput", () => {
  it("先用逐字稿原始名字、再用組員名字換成這次的 id", () => {
    const oldMessages = [msg(0, "Pinyu", OLD_A)];
    const cachedMembers = describeMembers(
      [
        { id: OLD_A, name: "品妤" },
        { id: OLD_B, name: "冠廷" }, // 沒發言
      ],
      oldMessages,
    );
    const now = remapCachedOutput(
      { members: cachedMembers, output },
      [
        { id: NEW_A, name: "王品妤" }, // 名字不同，但原始名字對得上
        { id: NEW_B, name: "冠廷" },
      ],
      [msg(0, "Pinyu", NEW_A)],
    );
    expect(now.tasks[0]!.owners.map((o) => o.memberId)).toEqual([NEW_A, NEW_B]);
  });

  it("對不到的 id 原樣保留（之後由 toDraftTasks 移除）", () => {
    const now = remapCachedOutput(
      { members: [{ id: OLD_A, name: "品妤", speakerRaws: [] }], output },
      [{ id: NEW_A, name: "別人" }],
      [],
    );
    expect(now.tasks[0]!.owners.map((o) => o.memberId)).toEqual([OLD_A, OLD_B]);
  });
});
