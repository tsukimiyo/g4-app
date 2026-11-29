// owner：E
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  buildCacheIndexSource,
  demoCacheKey,
  describeMembers,
  readDemoCache,
  remapCachedOutput,
} from "@/lib/agent/demo-cache";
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

describe("readDemoCache", () => {
  const file = {
    key: "k1",
    promptVersion: "v3",
    model: "m",
    createdAt: "2026-11-29T00:00:00.000Z",
    members: [],
    output,
  };

  it("有這個 key → 回傳快取；沒有 → null", async () => {
    expect((await readDemoCache("k1", { k1: file }))?.output).toEqual(output);
    expect(await readDemoCache("k2", { k1: file })).toBeNull();
  });

  it("不會把 Object 內建屬性當成快取", async () => {
    expect(await readDemoCache("toString", {})).toBeNull();
  });

  it("內容不符合 schema → 丟錯", async () => {
    await expect(
      readDemoCache("k1", { k1: { ...file, output: { tasks: "x" } } }),
    ).rejects.toThrow();
  });
});

describe("buildCacheIndexSource", () => {
  it("每份快取一行 import，排序固定、去重", () => {
    const src = buildCacheIndexSource(["bbb", "aaa", "bbb"]);
    expect(src).toContain('import c0 from "./aaa.json";\nimport c1 from "./bbb.json";');
    expect(src).toContain("  aaa: c0,\n  bbb: c1,\n");
  });

  it("數字開頭的 key 加引號", () => {
    expect(buildCacheIndexSource(["0abc"])).toContain('  "0abc": c0,');
  });

  it("沒有快取時輸出空物件", () => {
    expect(buildCacheIndexSource([])).toContain(
      "export const DEMO_CACHE: Record<string, unknown> = {};",
    );
  });

  it("repo 裡的 eval/cache-demo/index.ts 和 .json 檔一致（有人手改或忘了重新產生會失敗）", () => {
    const dir = path.join(process.cwd(), "eval", "cache-demo");
    const keys = readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -".json".length));
    const actual = readFileSync(path.join(dir, "index.ts"), "utf8").replace(/\r\n/g, "\n");
    expect(actual).toBe(buildCacheIndexSource(keys));
  });
});
