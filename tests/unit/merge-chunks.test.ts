// owner：E
import { describe, expect, it } from "vitest";
import {
  emptyMergeState,
  mergeChunkOutput,
  toDivisionOutput,
  type MergeState,
} from "@/lib/agent/merge-chunks";
import type { LlmChunkOutput } from "@/lib/agent/schemas/extract-division-chunk";

const A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const B = "0b7e4c1d-2f3a-4b5c-9d6e-1f2a3b4c5d6e";
const C = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const CHUNK1 = range(0, 20);
const CHUNK2 = range(15, 40); // 15–19 是重疊

type NewTask = LlmChunkOutput["newTasks"][number];
type Update = LlmChunkOutput["updates"][number];

const task = (o: Partial<NewTask> = {}): NewTask => ({
  title: "剪輯影片",
  owners: [{ memberId: A, part: null }],
  deadline: "2026-12-10",
  deadlineText: "下週四",
  evidence: [3],
  confidence: "high",
  ...o,
});

const update = (o: Partial<Update> = {}): Update => ({
  key: "t1",
  title: null,
  owners: null,
  deadline: null,
  deadlineText: null,
  evidence: [30],
  confidence: "high",
  ...o,
});

const chunk = (o: Partial<LlmChunkOutput> = {}): LlmChunkOutput => ({
  newTasks: [],
  updates: [],
  openQuestions: [],
  ...o,
});

/** 第一塊抽出「剪輯影片」（t1，A 負責） */
const afterFirst = (): MergeState =>
  mergeChunkOutput(emptyMergeState(), chunk({ newTasks: [task()] }), CHUNK1);

describe("mergeChunkOutput：新任務", () => {
  it("依序給 key（t1、t2…），跨塊繼續編號", () => {
    let s = mergeChunkOutput(
      emptyMergeState(),
      chunk({ newTasks: [task(), task({ title: "做簡報", evidence: [5] })] }),
      CHUNK1,
    );
    s = mergeChunkOutput(
      s,
      chunk({ newTasks: [task({ title: "寫報告", evidence: [25] })] }),
      CHUNK2,
    );
    expect(s.tasks.map((t) => [t.key, t.title])).toEqual([
      ["t1", "剪輯影片"],
      ["t2", "做簡報"],
      ["t3", "寫報告"],
    ]);
    expect(s.nextKey).toBe(4);
  });

  it("evidence 只留這一塊的編號；一個都不剩就不採用", () => {
    const s = mergeChunkOutput(
      emptyMergeState(),
      chunk({
        newTasks: [
          task({ evidence: [3, 3, 99, 1] }),
          task({ title: "憑空出現", evidence: [99] }),
          task({ title: "沒有依據", evidence: [] }),
        ],
      }),
      CHUNK1,
    );
    expect(s.tasks).toHaveLength(1);
    expect(s.tasks[0]!.evidence).toEqual([1, 3]);
  });

  it("標題和現有任務一樣（去空白、不分大小寫）→ 當作同一項，不重複", () => {
    let s = mergeChunkOutput(
      emptyMergeState(),
      chunk({ newTasks: [task({ title: "做 PPT" })] }),
      CHUNK1,
    );
    s = mergeChunkOutput(
      s,
      chunk({
        newTasks: [
          task({
            title: "  做  ppt ",
            owners: [{ memberId: B, part: null }],
            deadline: null,
            deadlineText: null,
            evidence: [22],
            confidence: "low",
          }),
        ],
      }),
      CHUNK2,
    );
    expect(s.tasks).toHaveLength(1);
    expect(s.tasks[0]).toMatchObject({
      key: "t1",
      title: "做 PPT",
      owners: [{ memberId: B, part: null }],
      deadline: "2026-12-10", // 新的沒提截止日 → 保留
      evidence: [3, 22],
      confidence: "low",
    });
  });

  it("標題相同但沒有負責人 → 不會把原本的負責人清掉", () => {
    const s = mergeChunkOutput(
      afterFirst(),
      chunk({ newTasks: [task({ owners: [], evidence: [25] })] }),
      CHUNK2,
    );
    expect(s.tasks[0]!.owners).toEqual([{ memberId: A, part: null }]);
  });
});

describe("mergeChunkOutput：改動前面的任務", () => {
  it("中途改口：換負責人，依據併入", () => {
    const s = mergeChunkOutput(
      afterFirst(),
      chunk({ updates: [update({ owners: [{ memberId: B, part: null }], evidence: [31] })] }),
      CHUNK2,
    );
    expect(s.tasks[0]).toMatchObject({
      owners: [{ memberId: B, part: null }],
      evidence: [3, 31],
      deadline: "2026-12-10",
      title: "剪輯影片",
    });
  });

  it("owners 為 [] → 變成沒人負責", () => {
    const s = mergeChunkOutput(afterFirst(), chunk({ updates: [update({ owners: [] })] }), CHUNK2);
    expect(s.tasks[0]!.owners).toEqual([]);
  });

  it("只改截止日；deadline 與 deadlineText 一起換", () => {
    const s = mergeChunkOutput(
      afterFirst(),
      chunk({ updates: [update({ deadline: null, deadlineText: "期末前" })] }),
      CHUNK2,
    );
    expect(s.tasks[0]).toMatchObject({
      owners: [{ memberId: A, part: null }],
      deadline: null,
      deadlineText: "期末前",
    });
  });

  it("改標題；空白標題不採用", () => {
    let s = mergeChunkOutput(
      afterFirst(),
      chunk({ updates: [update({ title: "剪輯期末影片" })] }),
      CHUNK2,
    );
    expect(s.tasks[0]!.title).toBe("剪輯期末影片");
    s = mergeChunkOutput(s, chunk({ updates: [update({ title: "  " })] }), CHUNK2);
    expect(s.tasks[0]!.title).toBe("剪輯期末影片");
  });

  it("沒有這一塊的依據 → 不套用（不准猜負責人）", () => {
    const before = afterFirst();
    const s = mergeChunkOutput(
      before,
      chunk({
        updates: [
          update({ owners: [{ memberId: B, part: null }], evidence: [] }),
          update({ owners: [{ memberId: B, part: null }], evidence: [3] }), // 上一塊的編號
          update({ owners: [{ memberId: B, part: null }], evidence: [99] }),
        ],
      }),
      CHUNK2,
    );
    expect(s.tasks).toEqual(before.tasks);
  });

  it("重疊區的訊息可以當依據", () => {
    const s = mergeChunkOutput(
      afterFirst(),
      chunk({ updates: [update({ owners: [{ memberId: C, part: null }], evidence: [17] })] }),
      CHUNK2,
    );
    expect(s.tasks[0]!.owners).toEqual([{ memberId: C, part: null }]);
  });

  it("不存在的 key 忽略", () => {
    const before = afterFirst();
    const s = mergeChunkOutput(before, chunk({ updates: [update({ key: "t9" })] }), CHUNK2);
    expect(s.tasks).toEqual(before.tasks);
  });

  it("沒被提到的任務原樣保留", () => {
    let s = mergeChunkOutput(
      emptyMergeState(),
      chunk({ newTasks: [task(), task({ title: "做簡報", evidence: [5] })] }),
      CHUNK1,
    );
    const second = s.tasks[1];
    s = mergeChunkOutput(s, chunk({ updates: [update({ owners: [] })] }), CHUNK2);
    expect(s.tasks[1]).toEqual(second);
  });
});

describe("mergeChunkOutput：其他", () => {
  it("openQuestions 換成最後一塊的清單", () => {
    let s = mergeChunkOutput(emptyMergeState(), chunk({ openQuestions: ["影片誰錄？"] }), CHUNK1);
    s = mergeChunkOutput(s, chunk({ openQuestions: ["海報要印幾張？"] }), CHUNK2);
    expect(s.openQuestions).toEqual(["海報要印幾張？"]);
  });

  it("不改動傳入的 state", () => {
    const before = afterFirst();
    const snapshot = structuredClone(before);
    mergeChunkOutput(
      before,
      chunk({
        updates: [update({ owners: [], deadline: "2026-12-20", title: "新標題" })],
        newTasks: [task({ title: "另一項", evidence: [20] })],
      }),
      CHUNK2,
    );
    expect(before).toEqual(snapshot);
  });
});

describe("toDivisionOutput", () => {
  it("拿掉 key，依最後的負責人重算 unassignedMembers（照名單順序）", () => {
    let s = mergeChunkOutput(
      emptyMergeState(),
      chunk({
        newTasks: [
          task(),
          task({ title: "做簡報", owners: [{ memberId: C, part: "前半" }], evidence: [5] }),
        ],
        openQuestions: ["影片誰錄？"],
      }),
      CHUNK1,
    );
    s = mergeChunkOutput(
      s,
      chunk({ updates: [update({ owners: [] })], openQuestions: [] }),
      CHUNK2,
    );
    const out = toDivisionOutput(s, [A, B, C]);
    expect(out.tasks[0]).not.toHaveProperty("key");
    expect(out.tasks.map((t) => t.title)).toEqual(["剪輯影片", "做簡報"]);
    expect(out.unassignedMembers).toEqual([A, B]);
    expect(out.openQuestions).toEqual([]);
  });

  it("沒有任何任務：全組都是 unassigned", () => {
    expect(toDivisionOutput(emptyMergeState(), [A, B])).toEqual({
      tasks: [],
      unassignedMembers: [A, B],
      openQuestions: [],
    });
  });
});
