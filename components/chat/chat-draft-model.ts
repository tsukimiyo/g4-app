// 聊天室「整理成分工草稿」的純函式（Week 3 聊天室 agent，設計見 Chat room prototype canvas「Version 2」）。
// owner：E。測試：tests/unit/chat-draft-model.test.ts
import type { Assignee, DraftTask } from "@/lib/schemas/division";

// ---------- Milestone 選單 ----------

export type PickerMilestone = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  /** 已結束的不能整理（分工頁的截止日上限就是結束日） */
  ended: boolean;
};

/** 選單順序：進行中 → 還沒開始（越早開始越前面）→ 已結束（越晚結束越前面） */
export function pickerMilestones(
  milestones: readonly Omit<PickerMilestone, "ended">[],
  today: string,
): PickerMilestone[] {
  const rank = (m: Omit<PickerMilestone, "ended">) =>
    m.endDate < today ? 2 : m.startDate > today ? 1 : 0;
  return [...milestones]
    .sort((a, b) => {
      const byRank = rank(a) - rank(b);
      if (byRank !== 0) return byRank;
      return rank(a) === 2
        ? b.endDate.localeCompare(a.endDate)
        : a.startDate.localeCompare(b.startDate);
    })
    .map((m) => ({ ...m, ended: m.endDate < today }));
}

// ---------- 草稿裡哪些任務是這次的變動 ----------

/** 生效中分工的任務（比對用） */
export type ActiveTask = {
  id: string;
  title: string;
  deadline: string;
  progress: number;
  assigneeIds: string[];
};

export type TaskKind = "add" | "edit";

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** 新任務 = 新增；跟生效中的版本不一樣 = 修改；一樣 = null（不是這次的變動） */
export function taskKind(
  task: DraftTask,
  active: ReadonlyMap<string, ActiveTask>,
): TaskKind | null {
  if (task.taskId === null) return "add";
  const before = active.get(task.taskId);
  if (!before) return "edit";
  return Object.keys(originalValues(task, before)).length > 0 ? "edit" : null;
}

/** 修改過的任務在生效版本裡原本的值，只放有變的欄位（草稿上顯示「原本…」） */
export function originalValues(
  task: DraftTask,
  before: ActiveTask,
): Partial<Pick<ActiveTask, "title" | "assigneeIds" | "deadline">> {
  const ids = task.assignees.map((a) => a.memberId);
  return {
    ...(before.title !== task.title && { title: before.title }),
    ...(!sameIds(before.assigneeIds, ids) && { assigneeIds: before.assigneeIds }),
    ...(before.deadline !== task.deadline && { deadline: before.deadline }),
  };
}

/** 生效中的任務被草稿拿掉了（送出後會刪除） */
export function removedTasks(
  tasks: readonly DraftTask[],
  active: readonly ActiveTask[],
): ActiveTask[] {
  const kept = new Set(tasks.map((t) => t.taskId));
  return active.filter((t) => !kept.has(t.id));
}

/**
 * 面板只顯示變動的任務；組員改的是這份子集合，改完要併回整份草稿（順序不變）。
 * visibleKeys 外的任務原封不動；子集合裡被刪掉的就刪掉；子集合多出來的接在最後。
 */
export function mergeVisible(
  full: readonly DraftTask[],
  visibleKeys: ReadonlySet<string>,
  nextVisible: readonly DraftTask[],
): DraftTask[] {
  const next = new Map(nextVisible.map((t) => [t.key, t]));
  const kept = full.flatMap((t) => {
    if (!visibleKeys.has(t.key)) return [t];
    const updated = next.get(t.key);
    return updated ? [updated] : [];
  });
  const known = new Set(full.map((t) => t.key));
  return [...kept, ...nextVisible.filter((t) => !known.has(t.key))];
}

// ---------- 大家同時改同一份草稿：三方合併 ----------

/** 內容一樣（順序也一樣）；兩邊都經過 DraftTask 解析，欄位順序固定 */
export function sameTasks(a: readonly DraftTask[], b: readonly DraftTask[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 負責人逐一合併：兩個人同時各加一位，兩位都要留下 */
function mergeAssignees(base: Assignee[], mine: Assignee[], theirs: Assignee[]): Assignee[] {
  const find = (list: Assignee[], id: string) => list.find((a) => a.memberId === id);
  const merged = theirs.flatMap((t) => {
    const before = find(base, t.memberId);
    const own = find(mine, t.memberId);
    if (!own) return before ? [] : [t]; // 我拿掉的 → 拿掉；對方剛加的 → 留著
    return [before && own.part !== before.part ? own : t];
  });
  const added = mine.filter(
    (m) => !find(base, m.memberId) && !merged.some((a) => a.memberId === m.memberId),
  );
  return [...merged, ...added];
}

function mergeTask(base: DraftTask, mine: DraftTask, theirs: DraftTask): DraftTask {
  const fields = changedFields(base, mine);
  if (fields.length === 0) return theirs;
  const merged = { ...theirs };
  if (fields.includes("title")) merged.title = mine.title;
  if (fields.includes("assignees"))
    merged.assignees = mergeAssignees(base.assignees, mine.assignees, theirs.assignees);
  if (fields.includes("deadline")) {
    merged.deadline = mine.deadline;
    merged.deadlineText = mine.deadlineText;
  }
  if (mine.confidence === null) merged.confidence = null;
  return merged;
}

/**
 * base = 我上次從伺服器拿到的、mine = 我改過的、theirs = 伺服器現在的。
 * - 不同欄位各自保留；同一個欄位兩邊都改，用我的（後存的算數）
 * - 我刪掉的：對方沒動過才刪；對方改過就留著
 * - 對方（或 AI 更新）拿掉的：不加回來
 */
export function mergeDrafts(
  base: readonly DraftTask[],
  mine: readonly DraftTask[],
  theirs: readonly DraftTask[],
): DraftTask[] {
  const baseByKey = new Map(base.map((t) => [t.key, t]));
  const mineByKey = new Map(mine.map((t) => [t.key, t]));
  const theirKeys = new Set(theirs.map((t) => t.key));
  const merged = theirs.flatMap((their) => {
    const before = baseByKey.get(their.key);
    const own = mineByKey.get(their.key);
    if (!before) return [their];
    if (!own) return changedFields(before, their).length > 0 ? [their] : [];
    return [mergeTask(before, own, their)];
  });
  const added = mine.filter((t) => !baseByKey.has(t.key) && !theirKeys.has(t.key));
  return [...merged, ...added];
}

// ---------- 「更新草稿」不覆蓋組員改過的欄位 ----------

export type EditedField = "title" | "assignees" | "deadline";
/** task key → 組員改過的欄位 */
export type EditedFields = Record<string, EditedField[]>;

function changedFields(before: DraftTask, after: DraftTask): EditedField[] {
  const fields: EditedField[] = [];
  if (before.title !== after.title) fields.push("title");
  if (JSON.stringify(before.assignees) !== JSON.stringify(after.assignees))
    fields.push("assignees");
  if (before.deadline !== after.deadline) fields.push("deadline");
  return fields;
}

/**
 * 組員改過的任務標成確認過（confidence = null；AI 產生或改過的是 high／low）：
 * - 還沒生效的 AI 建議：伺服器下次「更新草稿」會保留它、交給 AI 修改，而不是整筆換掉
 *   （lib/rules/revision-base.ts）
 * - 其他組員打開草稿時，也看得出這項是人改的（initialEdits）
 */
export function markConfirmed(
  previous: readonly DraftTask[],
  next: readonly DraftTask[],
): DraftTask[] {
  const before = new Map(previous.map((t) => [t.key, t]));
  return next.map((task) => {
    const old = before.get(task.key);
    const touched = !old || changedFields(old, task).length > 0;
    return touched && task.confidence !== null ? { ...task, confidence: null } : task;
  });
}

/**
 * 第一次打開草稿，不知道之前誰改過什麼：
 * 組員確認過（confidence null）又跟生效版本不同的任務，把不同的欄位都當成組員改的。
 * 空的欄位不算，AI 之後可以補。
 */
export function initialEdits(
  tasks: readonly DraftTask[],
  active: ReadonlyMap<string, ActiveTask>,
): EditedFields {
  const edited: EditedFields = {};
  for (const task of tasks) {
    if (task.confidence !== null) continue;
    const before = task.taskId === null ? undefined : active.get(task.taskId);
    const fields: EditedField[] = [];
    if (task.title !== before?.title) fields.push("title");
    const ids = task.assignees.map((a) => a.memberId);
    if (ids.length > 0 && !sameIds(ids, before?.assigneeIds ?? [])) fields.push("assignees");
    if (task.deadline !== null && task.deadline !== before?.deadline) fields.push("deadline");
    if (fields.length > 0) edited[task.key] = fields;
  }
  return edited;
}

/**
 * 草稿從 previous 變成 next，而且中間 AI 沒有整理過（同一份匯入）：改變的欄位就是組員改的，
 * 不管是自己還是其他人。已經不在草稿裡的任務不用再記。
 */
export function observeEdits(
  previous: readonly DraftTask[],
  next: readonly DraftTask[],
  edited: EditedFields,
): EditedFields {
  const before = new Map(previous.map((t) => [t.key, t]));
  const out: EditedFields = {};
  for (const task of next) {
    const old = before.get(task.key);
    const fields = new Set([...(edited[task.key] ?? []), ...(old ? changedFields(old, task) : [])]);
    if (fields.size > 0) out[task.key] = [...fields];
  }
  return out;
}

/**
 * AI 更新完草稿後，把組員改過的欄位改回組員的版本；沒改過的欄位用 AI 的結果。
 * 組員改過、但 AI 這次把整筆任務拿掉的，不會加回來。
 */
export function reapplyEdits(
  before: readonly DraftTask[],
  after: readonly DraftTask[],
  edited: EditedFields,
): DraftTask[] {
  const mine = new Map(before.map((t) => [t.key, t]));
  return after.map((task) => {
    const fields = edited[task.key];
    const own = mine.get(task.key);
    if (!fields?.length || !own) return task;
    const restored = { ...task };
    for (const field of fields) {
      if (field === "title") restored.title = own.title;
      if (field === "assignees") restored.assignees = own.assignees;
      if (field === "deadline") {
        restored.deadline = own.deadline;
        restored.deadlineText = own.deadlineText;
      }
    }
    return restored;
  });
}

// ---------- 聊天室裡的標記與新訊息數 ----------

/** 最後一則「時間 ≤ until」的訊息位置；標記畫在它後面。都比 until 晚（或沒有訊息）= -1 */
export function markerIndex(messages: readonly { createdAt: string }[], until: string): number {
  const limit = Date.parse(until);
  let index = -1;
  messages.forEach((m, i) => {
    if (Date.parse(m.createdAt) <= limit) index = i;
  });
  return index;
}

/** 上次整理（或送出）之後的新訊息數；since = null 表示從來沒整理過，全部都算 */
export function newMessageCount(
  messages: readonly { createdAt: string }[],
  since: string | null,
): number {
  if (since === null) return messages.length;
  const limit = Date.parse(since);
  return messages.filter((m) => Date.parse(m.createdAt) > limit).length;
}

/** 兩個 ISO 時間取比較晚的 */
export function laterOf(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

// ---------- 這間聊天室的整理紀錄 ----------

export type ChannelImport = { id: string; milestoneId: string; until: string };
/** Milestone 開著的草稿；importId = 最近併進去的匯入 */
export type OpenDraft = { importId: string | null; tasks: DraftTask[] };

/**
 * 有人存了草稿，讀到開著的那一份之後，畫面還需要重讀什麼（越少越好，每個開著聊天室的人都會做一次）：
 * - tasks：只是改了內容，換掉任務就好
 * - none：跟這間聊天室的草稿無關（別間聊天室或逐字稿的）
 * - history：這間的整理結果被別的匯入取代了
 * - all：草稿不在了（提交），生效中的任務也跟著變
 */
export function afterDraftChange(
  pendingImportId: string | null,
  open: OpenDraft | null,
): "tasks" | "none" | "history" | "all" {
  if (open === null) return "all";
  if (pendingImportId === null) return "none"; // 這間的整理完成時，匯入紀錄會另外通知
  return open.importId === pendingImportId ? "tasks" : "history";
}

export type ImportDraft = { importId: string; status: string };

/**
 * 從這間聊天室的匯入與草稿，找出：
 * - pending：最近一次整理、還在開著的草稿裡沒送出的（草稿狀態 draft、這份匯入沒生效過）
 * - submitted：最近一次整理後送出生效的
 * 開著的草稿換成別間聊天室或逐字稿的匯入時，這間的整理結果已經被取代，不算 pending。
 */
export function channelDraftHistory(
  imports: readonly ChannelImport[],
  drafts: readonly ImportDraft[],
): { pending: ChannelImport | null; submitted: ChannelImport | null } {
  const submittedIds = new Set(
    drafts.filter((d) => d.status === "active" || d.status === "superseded").map((d) => d.importId),
  );
  const openIds = new Set(drafts.filter((d) => d.status === "draft").map((d) => d.importId));
  const latestFirst = [...imports].sort((a, b) => Date.parse(b.until) - Date.parse(a.until));
  return {
    pending: latestFirst.find((i) => openIds.has(i.id) && !submittedIds.has(i.id)) ?? null,
    submitted: latestFirst.find((i) => submittedIds.has(i.id)) ?? null,
  };
}
