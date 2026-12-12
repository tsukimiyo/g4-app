// owner：E
import { describe, expect, it } from "vitest";
import {
  proposalsCacheKey,
  readProposalsCache,
  remapCachedProposals,
  type ProposalsCacheFile,
} from "@/lib/agent/proposals-cache";

const base = {
  situation: "absent" as const,
  problemTitle: "錄製影片",
  ownerNames: ["冠廷"],
  memberNames: ["品妤", "冠廷", "詩涵"],
  instruction: null,
};

describe("proposalsCacheKey", () => {
  it("組員順序、指示前後空白不影響；情境、任務、指示不同 → key 不同", () => {
    const k = proposalsCacheKey(base);
    expect(proposalsCacheKey({ ...base, memberNames: ["詩涵", "品妤", "冠廷"] })).toBe(k);
    expect(proposalsCacheKey({ ...base, instruction: "  " })).toBe(k);
    expect(proposalsCacheKey({ ...base, situation: "help" })).not.toBe(k);
    expect(proposalsCacheKey({ ...base, problemTitle: "撰寫說明文字" })).not.toBe(k);
    expect(proposalsCacheKey({ ...base, instruction: "不要找品妤" })).not.toBe(k);
    expect(k).toMatch(/^p[0-9a-f]{16}$/);
  });
});

const file: ProposalsCacheFile = {
  kind: "proposals",
  key: "pkey",
  promptVersion: "v6",
  model: "m",
  createdAt: "2026-12-12T00:00:00Z",
  today: "2026-12-11",
  members: [
    { id: "old-a", name: "品妤" },
    { id: "old-b", name: "冠廷" },
  ],
  otherTasks: [
    { key: "t1", title: "製作 prototype 畫面" },
    { key: "t2", title: "已刪除的任務" },
  ],
  output: {
    proposals: [
      {
        template: "c",
        title: "x",
        summary: "y",
        dropped: null,
        changes: [
          {
            target: "problem",
            title: null,
            owners: [{ memberId: "old-a", part: null }],
            deadline: "2026-12-13",
          },
          {
            target: "T1",
            title: null,
            owners: [{ memberId: "old-b", part: null }],
            deadline: null,
          },
          { target: "t2", title: null, owners: null, deadline: "2026-12-12" },
        ],
      },
    ],
  },
};

describe("readProposalsCache", () => {
  it("有這個 key 而且是方案快取 → 回傳；分工快取或沒有 → null", () => {
    expect(readProposalsCache("pkey", { pkey: file })?.key).toBe("pkey");
    expect(readProposalsCache("pkey", { pkey: { ...file, kind: undefined } })).toBeNull();
    expect(readProposalsCache("nope", { pkey: file })).toBeNull();
    expect(readProposalsCache("toString", {})).toBeNull();
  });
});

describe("remapCachedProposals", () => {
  it("組員 id 用名字換、任務 key 用標題換、截止日平移天數", () => {
    const out = remapCachedProposals(file, {
      members: [
        { id: "new-a", name: "品妤" },
        { id: "new-b", name: "冠廷" },
      ],
      otherTasks: [
        { key: "t1", title: "撰寫說明文字" },
        { key: "t2", title: "製作 prototype 畫面" },
      ],
      today: "2026-12-14",
    });
    expect(out.proposals[0]!.changes).toEqual([
      {
        target: "problem",
        title: null,
        owners: [{ memberId: "new-a", part: null }],
        deadline: "2026-12-16",
      },
      { target: "t2", title: null, owners: [{ memberId: "new-b", part: null }], deadline: null },
      { target: "missing", title: null, owners: null, deadline: "2026-12-15" },
    ]);
  });
});
