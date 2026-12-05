// 長逐字稿切塊抽取：把每一塊的輸出依序套進同一份任務清單。owner：E
// 純函式；測試：tests/unit/merge-chunks.test.ts
//
// 流程（extractDivision 串接時）：
//   let state = emptyMergeState();
//   for (const chunk of chunkMessages(messages)) {
//     const output = await LLM(這一塊的訊息 + state.tasks)  // LlmChunkOutput
//     state = mergeChunkOutput(state, output, chunk.map((m) => m.idx));
//   }
//   toDraftTasks(toDivisionOutput(state, memberIds), ...)
import type { LlmChunkOutput } from "@/lib/agent/schemas/extract-division-chunk";
import type { LlmDivisionOutput } from "@/lib/agent/schemas/extract-division";

type LlmTask = LlmDivisionOutput["tasks"][number];

/** 程式保管的任務；key 給下一塊的 prompt 用來指名要改哪一項 */
export type MergedTask = LlmTask & { key: string };

export type MergeState = {
  tasks: MergedTask[];
  openQuestions: string[];
  /** 下一個新任務的 key 編號（t1、t2…） */
  nextKey: number;
};

export function emptyMergeState(): MergeState {
  return { tasks: [], openQuestions: [], nextKey: 1 };
}

const normalizeTitle = (title: string) => title.trim().toLowerCase().replace(/\s+/g, " ");

/** 只留這一塊裡的訊息編號，去重並排序 */
function evidenceIn(evidence: number[], chunkIdx: ReadonlySet<number>): number[] {
  return [...new Set(evidence)].filter((i) => chunkIdx.has(i)).sort((a, b) => a - b);
}

function unionEvidence(a: number[], b: number[]): number[] {
  return [...new Set([...a, ...b])].sort((x, y) => x - y);
}

/**
 * 把一塊的輸出套進目前的清單，回傳新的 state（不改動傳入的物件）。
 *
 * 規則（硬規則「不准猜負責人」：每個改動都要有這一塊的訊息當依據）：
 * - evidence 只算這一塊的訊息編號（chunkIdx）；過濾後為空 → 這個新任務／改動整個不採用
 * - updates：
 *   - key 不存在 → 忽略
 *   - title、owners 為 null → 不改；owners 為 [] → 改成沒人負責（討論中有人說不做了）
 *   - deadline 與 deadlineText 都是 null → 不改截止日；有一個不是 null → 兩個一起換掉
 *   - evidence 併入原本的依據；confidence 換成這次的
 * - newTasks：
 *   - 標題（去空白、不分大小寫）和現有任務一樣 → 當作改動同一項（LLM 沒照指示用 key 時的保險）：
 *     owners 非空才換、截止日有值才換、evidence 合併
 *   - 其他 → 加到清單最後，給新的 key
 * - openQuestions：換成這一塊的清單（LLM 看過前面的問題，已有結論的會拿掉）
 * - 沒被提到的任務原樣保留；不提供刪除任務（交給組員在分工調整頁刪）
 */
export function mergeChunkOutput(
  state: MergeState,
  output: LlmChunkOutput,
  chunkIdx: Iterable<number>,
): MergeState {
  const inChunk = new Set(chunkIdx);
  const tasks = state.tasks.map((t) => ({ ...t }));
  let nextKey = state.nextKey;

  for (const u of output.updates) {
    const task = tasks.find((t) => t.key === u.key);
    if (!task) continue;
    const evidence = evidenceIn(u.evidence, inChunk);
    if (evidence.length === 0) continue;

    if (u.title !== null && u.title.trim()) task.title = u.title;
    if (u.owners !== null) task.owners = u.owners;
    if (u.deadline !== null || u.deadlineText !== null) {
      task.deadline = u.deadline;
      task.deadlineText = u.deadlineText;
    }
    task.evidence = unionEvidence(task.evidence, evidence);
    task.confidence = u.confidence;
  }

  for (const n of output.newTasks) {
    const evidence = evidenceIn(n.evidence, inChunk);
    if (evidence.length === 0) continue;

    const same = tasks.find((t) => normalizeTitle(t.title) === normalizeTitle(n.title));
    if (same) {
      if (n.owners.length > 0) same.owners = n.owners;
      if (n.deadline !== null || n.deadlineText !== null) {
        same.deadline = n.deadline;
        same.deadlineText = n.deadlineText;
      }
      same.evidence = unionEvidence(same.evidence, evidence);
      same.confidence = n.confidence;
      continue;
    }

    tasks.push({ ...n, evidence, key: `t${nextKey++}` });
  }

  return { tasks, openQuestions: [...output.openQuestions], nextKey };
}

/**
 * 全部的塊都套完之後，轉成和不切塊時一樣的 LlmDivisionOutput，接著照常交給 toDraftTasks()。
 * unassignedMembers 依最後的負責人重新計算（memberIds 依組員名單順序）。
 */
export function toDivisionOutput(state: MergeState, memberIds: string[]): LlmDivisionOutput {
  const tasks = state.tasks.map(({ key: _key, ...t }) => t);
  const owned = new Set(tasks.flatMap((t) => t.owners.map((o) => o.memberId)));
  return {
    tasks,
    unassignedMembers: memberIds.filter((id) => !owned.has(id)),
    openQuestions: [...state.openQuestions],
  };
}
