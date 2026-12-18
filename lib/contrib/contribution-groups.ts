// 貢獻表的排法（12/19 組上決議）：人 → 里程碑 → 任務。owner：D
// 純函式，前端頁面、助教查看頁、寄給助教的附件共用。測試：tests/unit/contribution-groups.test.ts
// - 負責的任務只寫任務名稱；幫忙、接手、協調寫成「幫忙「任務」」
// - 接受求助的人會被加進共同負責，但貢獻表只寫「幫忙」，不重複寫成負責（12/19 Q9）
// - 不在任何里程碑的項目（討論中新增的、找不到任務的）放最後的「其他」
import type {
  ContributionItem,
  ContributionMilestones,
} from "@/lib/schemas/week3-contribution-review";

export const KIND_PREFIX = {
  owner: null,
  help: "幫忙",
  takeover: "接手",
  coordination: "協調",
} as const;

export type GroupEntry = {
  key: string;
  /** 負責 = null；其他 = 幫忙／接手／協調 */
  prefix: string | null;
  title: string;
  done: boolean;
  part: string | null;
  partners: string[];
};

export type MilestoneGroup = { id: string | null; name: string; entries: GroupEntry[] };

export function personGroups(
  items: readonly ContributionItem[],
  memberId: string,
  names: ReadonlyMap<string, string>,
  m: ContributionMilestones,
): MilestoneGroup[] {
  const helped = new Set(
    items.flatMap((i) =>
      i.kind === "help" && i.taskId && i.people.some((p) => p.memberId === memberId)
        ? [i.taskId]
        : [],
    ),
  );
  const groups = new Map<string | null, GroupEntry[]>();
  for (const i of items) {
    const mine = i.people.find((p) => p.memberId === memberId);
    if (!mine) continue;
    if (i.kind === "owner" && i.taskId && helped.has(i.taskId)) continue;
    const milestoneId = (i.taskId && m.taskMilestones[i.taskId]) || null;
    const list = groups.get(milestoneId) ?? [];
    list.push({
      key: i.key,
      prefix: KIND_PREFIX[i.kind],
      title: i.title,
      done: i.done,
      part: mine.part,
      partners: i.people
        .filter((p) => p.memberId !== memberId)
        .map((p) => names.get(p.memberId) ?? "已退出的組員"),
    });
    groups.set(milestoneId, list);
  }
  // 負責的在前，幫忙、接手、協調在後（同一種照原本順序）
  const order = (e: GroupEntry) => (e.prefix === null ? 0 : 1);
  const sorted = (entries: GroupEntry[]) => [...entries].sort((a, b) => order(a) - order(b));
  const out: MilestoneGroup[] = m.milestones.flatMap((ms) => {
    const entries = groups.get(ms.id);
    return entries ? [{ id: ms.id, name: ms.name, entries: sorted(entries) }] : [];
  });
  const known = new Set(m.milestones.map((ms) => ms.id));
  const rest = [...groups.entries()]
    .filter(([id]) => id === null || !known.has(id))
    .flatMap(([, entries]) => entries);
  if (rest.length > 0) out.push({ id: null, name: "其他", entries: sorted(rest) });
  return out;
}

/** 一個項目的文字：「任務」或「幫忙「任務」」，加上負責的部分 */
export function entryText(e: GroupEntry): string {
  const title = e.prefix ? `${e.prefix}「${e.title}」` : e.title;
  return e.part ? `${title}・${e.part}` : title;
}
