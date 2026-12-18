// 貢獻表清單：從系統紀錄建立最初的清單、把 AI 依討論提出的改動套上去。owner：E
// 純函式；測試：tests/unit/contribution-list.test.ts
import type { LlmContributionRevision } from "@/lib/agent/schemas/contribution-revision";
import type { ContributionItem } from "@/lib/schemas/week3-contribution-review";
import type { Assignee } from "@/lib/schemas/division";
import type { ContributionsResponse } from "@/lib/schemas/week3-contributions";

type ContributionRecord = ContributionsResponse["members"][number]["contributions"][number];

const TITLE_MAX = 40;
const PART_MAX = 40;

// ---------- 最初的清單 ----------

export type ContributionTask = {
  taskId: string;
  title: string;
  progress: number;
  assignees: Assignee[];
};

/**
 * 生效中的任務 → 負責（還沒完工的 done = false；接受求助加入的人不算）；系統紀錄 → 完工、幫忙、接手、協調。
 * - 完工紀錄併進同一項任務的「負責」：後來被改派走的人也保留；任務已不在生效分工裡就自己一項
 * - 幫忙、接手、協調：同一種、同一個任務的合成一項，標題用任務名稱（找不到就用紀錄原文）
 */
export function buildContributionList(
  activeTasks: readonly ContributionTask[],
  records: readonly Pick<ContributionRecord, "memberId" | "kind" | "content" | "taskId">[],
  taskTitles: ReadonlyMap<string, string>,
  newKey: () => string,
): ContributionItem[] {
  // 12/19 Q9：接受求助被加進共同負責的人只算「幫忙」，不重複列在負責
  const helpers = new Set(
    records.flatMap((r) => (r.kind === "help" && r.taskId ? [`${r.taskId}:${r.memberId}`] : [])),
  );
  const items: ContributionItem[] = activeTasks
    .map((t) => ({
      ...t,
      assignees: t.assignees.filter((a) => !helpers.has(`${t.taskId}:${a.memberId}`)),
    }))
    .filter((t) => t.assignees.length > 0)
    .map((t) => ({
      key: newKey(),
      kind: "owner",
      title: clip(t.title, TITLE_MAX),
      taskId: t.taskId,
      done: t.progress >= 100,
      people: t.assignees.map((a) => ({ ...a })),
    }));
  for (const r of records) {
    const title = clip((r.taskId && taskTitles.get(r.taskId)) || r.content, TITLE_MAX);
    if (!title) continue;
    const same = items.find(
      (i) =>
        i.kind === r.kind &&
        (r.taskId !== null ? i.taskId === r.taskId : i.taskId === null && i.title === title),
    );
    if (!same) {
      const people = [{ memberId: r.memberId, part: null }];
      items.push({ key: newKey(), kind: r.kind, title, taskId: r.taskId, done: true, people });
    } else if (!same.people.some((p) => p.memberId === r.memberId)) {
      same.people.push({ memberId: r.memberId, part: null });
    }
  }
  return items;
}

// ---------- 套用 AI 的改動 ----------

export type CurrentContributions = {
  items: readonly ContributionItem[];
  openQuestions: readonly string[];
};

export type ApplyContributionContext = {
  members: readonly { id: string; name: string }[];
  /** 這次討論的訊息；evidence 只能指向組員說的話 */
  messages: readonly { idx: number; memberId: string | null }[];
  newKey: () => string;
};

export type ContributionRevision = {
  /** 整份新清單：原本的順序不變，沒改到的原樣保留，新增的在最後 */
  items: ContributionItem[];
  openQuestions: string[];
  changedKeys: string[];
  addedKeys: string[];
  /** 人都被拿掉、整項刪除的 */
  removedKeys: string[];
};

/**
 * - 每個新增、改動都要有這次討論的組員訊息當依據，否則不套用；不在名單上的人忽略
 * - 拿掉人要「本人說過話」或「至少兩位組員」在依據裡：一個人不能單方面刪掉別人的貢獻，
 *   不符合就不動，改成一則待確認問題
 * - 新增的項目跟現有的同一種、同名 → 把人併進去，不重複新增
 */
export function applyContributionRevision(
  current: CurrentContributions,
  output: LlmContributionRevision,
  ctx: ApplyContributionContext,
): ContributionRevision {
  const names = new Map(ctx.members.map((m) => [m.id, m.name]));
  const speakerOf = new Map(
    ctx.messages.flatMap((m) =>
      m.memberId !== null && names.has(m.memberId) ? [[m.idx, m.memberId] as const] : [],
    ),
  );
  const speakersOf = (evidence: readonly number[]) =>
    new Set(evidence.flatMap((i) => speakerOf.get(i) ?? []));

  const items = current.items.map((i) => ({ ...i, people: i.people.map((p) => ({ ...p })) }));
  const before = new Map(current.items.map((i) => [i.key, JSON.stringify(i)]));
  const blocked: string[] = [];

  for (const u of output.updates) {
    const item = items.find((i) => i.key === u.key);
    const speakers = speakersOf(u.evidence);
    if (!item || speakers.size === 0) continue;
    if (u.title?.trim()) item.title = clip(u.title, TITLE_MAX);
    addPeople(item.people, u.addPeople, names);
    for (const id of new Set(u.removeMemberIds)) {
      if (!item.people.some((p) => p.memberId === id)) continue;
      if (speakers.has(id) || speakers.size >= 2)
        item.people = item.people.filter((p) => p.memberId !== id);
      else blocked.push(`要把${names.get(id) ?? "已退出的組員"}從「${item.title}」拿掉嗎？`);
    }
  }

  const added: ContributionItem[] = [];
  for (const n of output.newItems) {
    const title = clip(n.title, TITLE_MAX);
    if (!title || speakersOf(n.evidence).size === 0) continue;
    const same = [...items, ...added].find(
      (i) => i.kind === n.kind && i.people.length > 0 && normalize(i.title) === normalize(title),
    );
    if (same) {
      addPeople(same.people, n.people, names);
      continue;
    }
    const people: Assignee[] = [];
    addPeople(people, n.people, names);
    if (people.length > 0)
      added.push({ key: ctx.newKey(), kind: n.kind, title, taskId: null, done: true, people });
  }

  const kept = items.filter((i) => i.people.length > 0);
  return {
    items: [...kept, ...added],
    openQuestions: [
      ...new Set([...output.openQuestions.map((q) => q.trim()).filter(Boolean), ...blocked]),
    ],
    changedKeys: kept.filter((i) => JSON.stringify(i) !== before.get(i.key)).map((i) => i.key),
    addedKeys: added.map((i) => i.key),
    removedKeys: items.filter((i) => i.people.length === 0).map((i) => i.key),
  };
}

/** 加人；已經在裡面的只更新負責的部分（沒寫就不動） */
function addPeople(
  people: Assignee[],
  extra: readonly Assignee[],
  names: ReadonlyMap<string, string>,
): void {
  for (const p of extra) {
    if (!names.has(p.memberId)) continue;
    const part = clip(p.part ?? "", PART_MAX) || null;
    const old = people.find((x) => x.memberId === p.memberId);
    if (!old) people.push({ memberId: p.memberId, part });
    else if (part) old.part = part;
  }
}

const normalize = (title: string) => title.trim().toLowerCase().replace(/\s+/g, " ");

function clip(text: string, max: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}
