// owner：E
import { describe, expect, it } from "vitest";
import { applyRevision, toMergedTasks, type CurrentDraft } from "@/lib/agent/apply-revision";
import type { LlmChunkOutput } from "@/lib/agent/schemas/extract-division-chunk";
import type { DraftTask } from "@/lib/schemas/division";

const A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const B = "0b7e4c1d-2f3a-4b5c-9d6e-1f2a3b4c5d6e";
const OUTSIDER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const TASK_ID = "3d2c1b0a-9f8e-4d7c-8b6a-5f4e3d2c1b0a";

type NewTask = LlmChunkOutput["newTasks"][number];
type Update = LlmChunkOutput["updates"][number];

const draftTask = (o: Partial<DraftTask> = {}): DraftTask => ({
  key: "k-slides",
  taskId: TASK_ID,
  title: "做簡報",
  assignees: [{ memberId: A, part: null }],
  deadline: "2026-12-10",
  deadlineText: "下週四",
  evidence: [99],
  confidence: "high",
  reportEveryDays: 2,
  reportTime: "20:00",
  ...o,
});

const newTask = (o: Partial<NewTask> = {}): NewTask => ({
  title: "錄 demo 影片",
  owners: [{ memberId: B, part: null }],
  deadline: "2026-12-12",
  deadlineText: "下週六",
  evidence: [4],
  confidence: "high",
  ...o,
});

const update = (o: Partial<Update> = {}): Update => ({
  key: "e1",
  title: null,
  owners: null,
  deadline: null,
  deadlineText: null,
  evidence: [2],
  confidence: "high",
  ...o,
});

const output = (o: Partial<LlmChunkOutput> = {}): LlmChunkOutput => ({
  newTasks: [],
  updates: [],
  openQuestions: [],
  ...o,
});

const current = (tasks: DraftTask[], openQuestions: string[] = []): CurrentDraft => ({
  tasks,
  openQuestions,
});

let counter = 0;
const ctx = () => {
  counter = 0;
  return {
    memberIds: new Set([A, B]),
    messageIdx: [0, 1, 2, 3, 4, 5],
    newKey: () => `new-${++counter}`,
  };
};

describe("toMergedTasks", () => {
  it("依序給 e1、e2…，手動任務沒有 confidence 時當 high", () => {
    const merged = toMergedTasks([draftTask(), draftTask({ key: "k2", confidence: null })]);
    expect(merged.map((t) => t.key)).toEqual(["e1", "e2"]);
    expect(merged[1]!.confidence).toBe("high");
    expect(merged[0]!.evidence).toEqual([]);
  });
});

describe("applyRevision", () => {
  it("LLM 沒提到的任務原樣保留（同一個物件內容，含 evidence 與回報設定）", () => {
    const original = draftTask();
    const result = applyRevision(current([original]), output(), ctx());
    expect(result.tasks).toEqual([original]);
    expect(result.changedKeys).toEqual([]);
    expect(result.addedKeys).toEqual([]);
  });

  it("重試同一份逐字稿：LLM 用標題相同的 newTasks 回報既有任務 → 併進去，不會重複", () => {
    const result = applyRevision(
      current([draftTask()]),
      output({ newTasks: [newTask({ title: " 做簡報 ", owners: [], evidence: [1] })] }),
      ctx(),
    );
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0]!.key).toBe("k-slides");
    expect(result.tasks[0]!.assignees).toEqual([{ memberId: A, part: null }]); // owners [] 不換人
    expect(result.addedKeys).toEqual([]);
  });

  it("updates 改負責人與截止日：保留 key、taskId、回報設定，evidence 換成這份逐字稿的", () => {
    const result = applyRevision(
      current([draftTask()]),
      output({
        updates: [
          update({
            owners: [{ memberId: B, part: null }],
            deadline: "2026-12-08",
            deadlineText: "下週二",
            evidence: [2, 3],
            confidence: "low",
          }),
        ],
      }),
      ctx(),
    );
    expect(result.tasks).toEqual([
      {
        key: "k-slides",
        taskId: TASK_ID,
        title: "做簡報",
        assignees: [{ memberId: B, part: null }],
        deadline: "2026-12-08",
        deadlineText: "下週二",
        evidence: [2, 3],
        confidence: "low",
        reportEveryDays: 2,
        reportTime: "20:00",
      },
    ]);
    expect(result.changedKeys).toEqual(["k-slides"]);
  });

  it("改動沒有這份逐字稿的依據 → 不套用", () => {
    const original = draftTask();
    const result = applyRevision(
      current([original]),
      output({ updates: [update({ owners: [], evidence: [42] })] }),
      ctx(),
    );
    expect(result.tasks).toEqual([original]);
    expect(result.changedKeys).toEqual([]);
  });

  it("不存在的 key 被忽略", () => {
    const original = draftTask();
    const result = applyRevision(
      current([original]),
      output({ updates: [update({ key: "e9" })] }),
      ctx(),
    );
    expect(result.tasks).toEqual([original]);
  });

  it("新任務加在最後，用 newKey 給 key，負責人不在名單的被移除", () => {
    const result = applyRevision(
      current([draftTask()]),
      output({
        newTasks: [
          newTask({
            owners: [
              { memberId: B, part: null },
              { memberId: OUTSIDER, part: null },
            ],
          }),
        ],
      }),
      ctx(),
    );
    expect(result.tasks.map((t) => t.key)).toEqual(["k-slides", "new-1"]);
    expect(result.tasks[1]!.assignees).toEqual([{ memberId: B, part: null }]);
    expect(result.tasks[1]!.taskId).toBeNull();
    expect(result.addedKeys).toEqual(["new-1"]);
  });

  it("新任務沒有依據 → 丟掉", () => {
    const result = applyRevision(
      current([]),
      output({ newTasks: [newTask({ evidence: [77] })] }),
      ctx(),
    );
    expect(result.tasks).toEqual([]);
    expect(result.addedKeys).toEqual([]);
  });

  it("改動後的截止日格式錯 → deadline 為 null、保留原文", () => {
    const result = applyRevision(
      current([draftTask()]),
      output({ updates: [update({ deadline: "12/8", deadlineText: "下週二" })] }),
      ctx(),
    );
    expect(result.tasks[0]!.deadline).toBeNull();
    expect(result.tasks[0]!.deadlineText).toBe("下週二");
  });

  it("任務順序不變：改到中間那項也留在原位", () => {
    const tasks = [
      draftTask({ key: "a", title: "甲" }),
      draftTask({ key: "b", title: "乙" }),
      draftTask({ key: "c", title: "丙" }),
    ];
    const result = applyRevision(
      current(tasks),
      output({ updates: [update({ key: "e2", title: "乙改" })], newTasks: [newTask()] }),
      ctx(),
    );
    expect(result.tasks.map((t) => t.title)).toEqual(["甲", "乙改", "丙", "錄 demo 影片"]);
    expect(result.changedKeys).toEqual(["b"]);
  });

  it("openQuestions 換成 LLM 回的完整清單，去掉空白與重複", () => {
    const result = applyRevision(
      current([], ["誰上台？"]),
      output({ openQuestions: ["要不要做海報？", " 要不要做海報？ ", ""] }),
      ctx(),
    );
    expect(result.openQuestions).toEqual(["要不要做海報？"]);
  });
});
