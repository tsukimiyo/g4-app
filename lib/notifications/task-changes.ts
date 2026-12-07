// owner: D | 通知內文「跟你有關的部分」（12/8 決議：最新動態）。純函式，方便測試。
import { shortDate } from "@/lib/format-time";

export type TaskBrief = { title: string; deadline: string };
/** memberId → (taskId → 任務) ；只放生效中的任務 */
export type Assignments = Map<string, Map<string, TaskBrief>>;

export type MyTaskChanges = {
  added: TaskBrief[];
  removed: TaskBrief[];
  /** 還是你負責、但截止日變了 */
  moved: TaskBrief[];
  /** 變動後你負責幾項 */
  total: number;
};

export function myTaskChanges(
  before: Assignments,
  after: Assignments,
  memberId: string,
): MyTaskChanges {
  const was = before.get(memberId) ?? new Map<string, TaskBrief>();
  const now = after.get(memberId) ?? new Map<string, TaskBrief>();
  const added: TaskBrief[] = [];
  const moved: TaskBrief[] = [];
  for (const [taskId, task] of now) {
    const old = was.get(taskId);
    if (!old) added.push(task);
    else if (old.deadline !== task.deadline) moved.push(task);
  }
  const removed = [...was].filter(([taskId]) => !now.has(taskId)).map(([, task]) => task);
  return { added, removed, moved, total: now.size };
}

/** 「A」「B」「C」等 5 項 */
export function titleList(tasks: readonly TaskBrief[], max = 3): string {
  const shown = tasks
    .slice(0, max)
    .map((t) => `「${t.title}」`)
    .join("");
  return tasks.length > max ? `${shown}等 ${tasks.length} 項` : shown;
}

function movedText(moved: readonly TaskBrief[]): string {
  const dates = new Set(moved.map((t) => t.deadline));
  return dates.size === 1
    ? `${titleList(moved)}截止日改成 ${shortDate(moved[0]!.deadline)}`
    : `${titleList(moved)}截止日有變動`;
}

/** 分工生效：每個人看到自己多了／少了哪些任務 */
export function divisionBody(c: MyTaskChanges): string {
  const parts: string[] = [];
  if (c.added.length) parts.push(`你有 ${c.added.length} 項新任務：${titleList(c.added)}`);
  if (c.removed.length) parts.push(`你不再負責${titleList(c.removed)}`);
  if (c.moved.length) parts.push(movedText(c.moved));
  if (parts.length) return `${parts.join("；")}。`;
  return c.total ? `你負責的 ${c.total} 項任務沒有變動。` : "這次沒有分配給你的任務。";
}

/** Milestone 截止日提前：被改到的人看到自己的任務；其他人看到一般說明 */
export function milestoneBody(c: MyTaskChanges, general: string | null): string | null {
  if (!c.moved.length) return general;
  return [`你負責的${movedText(c.moved)}`, general].filter(Boolean).join("。");
}
