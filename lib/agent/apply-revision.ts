// 把「改現有分工」的 LLM 輸出套回目前的草稿。owner：E
// 純函式；測試：tests/unit/apply-revision.test.ts
//
// 套用規則沿用 mergeChunkOutput()（lib/agent/merge-chunks.ts）：每個改動都要有這份逐字稿的訊息當依據、
// 不能刪任務、標題和現有任務一樣的「新任務」當作改動同一項。這裡多負責兩件事：
// - 草稿任務 ⇄ LLM 看到的短 key（e1、e2…）的對照；新任務的 key 是 t1、t2…，不會撞到
// - 沒被改到的任務原樣回傳（key、taskId、回報頻率、evidence 都不動）；
//   被改到的任務保留 key、taskId、回報設定，其他欄位照 toDraftTasks() 的規則整理，
//   evidence 換成這份逐字稿的訊息編號（草稿只記得一份 import，舊的編號對不回來）
import { emptyMergeState, mergeChunkOutput, type MergedTask } from "@/lib/agent/merge-chunks";
import type { LlmChunkOutput } from "@/lib/agent/schemas/extract-division-chunk";
import { toDraftTasks } from "@/lib/agent/to-draft-tasks";
import type { DraftTask } from "@/lib/schemas/division";

export type CurrentDraft = { tasks: DraftTask[]; openQuestions: string[] };

export type ApplyRevisionContext = {
  memberIds: Set<string>;
  /** 這份逐字稿所有訊息的 idx；evidence 只能指向這些 */
  messageIdx: number[];
  newKey: () => string; // 通常傳 nanoid
};

export type ApplyRevisionResult = {
  tasks: DraftTask[];
  openQuestions: string[];
  /** 被改動的既有任務（DraftTask.key） */
  changedKeys: string[];
  /** 新增的任務（DraftTask.key） */
  addedKeys: string[];
};

export const shortKey = (index: number) => `e${index + 1}`;

/** 草稿任務 → LLM 看到的樣子（MergedTask）；手動任務沒有 confidence，先當 high（只用來判斷有沒有被改） */
export function toMergedTasks(tasks: DraftTask[]): MergedTask[] {
  return tasks.map((t, i) => ({
    key: shortKey(i),
    title: t.title,
    owners: t.assignees.map((a) => ({ memberId: a.memberId, part: a.part })),
    deadline: t.deadline,
    deadlineText: t.deadlineText,
    evidence: [],
    confidence: t.confidence ?? "high",
  }));
}

export function applyRevision(
  current: CurrentDraft,
  output: LlmChunkOutput,
  ctx: ApplyRevisionContext,
): ApplyRevisionResult {
  const before = toMergedTasks(current.tasks);
  const merged = mergeChunkOutput(
    { ...emptyMergeState(), tasks: before, openQuestions: [...current.openQuestions] },
    output,
    ctx.messageIdx,
  );

  // toDraftTasks 用 messageCount 檢查 evidence 範圍；mergeChunkOutput 已經只留 messageIdx 裡的編號
  const messageCount = Math.max(-1, ...ctx.messageIdx) + 1;
  const normalize = (t: MergedTask, key: string) =>
    toDraftTasks(
      { tasks: [t], unassignedMembers: [], openQuestions: [] },
      { memberIds: ctx.memberIds, messageCount, newKey: () => key },
    )[0];

  const tasks: DraftTask[] = [];
  const changedKeys: string[] = [];
  const addedKeys: string[] = [];

  merged.tasks.forEach((t, i) => {
    if (i < before.length) {
      const original = current.tasks[i]!;
      const fixed = isSame(t, before[i]!) ? undefined : normalize(t, original.key);
      if (!fixed) {
        tasks.push(original);
        return;
      }
      tasks.push({
        ...fixed,
        taskId: original.taskId,
        reportEveryDays: original.reportEveryDays,
        reportTime: original.reportTime,
      });
      changedKeys.push(original.key);
      return;
    }
    const added = normalize(t, ctx.newKey());
    if (!added) return;
    tasks.push(added);
    addedKeys.push(added.key);
  });

  return {
    tasks,
    openQuestions: dedupe(merged.openQuestions),
    changedKeys,
    addedKeys,
  };
}

function isSame(a: MergedTask, b: MergedTask): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function dedupe(questions: string[]): string[] {
  const seen = new Set<string>();
  return questions.flatMap((q) => {
    const text = q.trim();
    if (!text || seen.has(text)) return [];
    seen.add(text);
    return [text];
  });
}
