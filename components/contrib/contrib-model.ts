// 貢獻表：只列負責了什麼（多人負責時附上一起做的人），不做分數、比例、排行。owner：B（Week 2）
import type { ContributionItem } from "@/lib/schemas/week3-contribution-review";

type Person = { id: string; displayName: string; color: string };
type Task = { title: string; assignees: { memberId: string; part: string | null }[] };

export type Contribution<P extends Person = Person> = {
  member: P;
  /** 負責的任務，順序照傳進來的；自己一個人負責時 part = null、partners = [] */
  tasks: { title: string; part: string | null; partners: string[] }[];
};

/** 組員順序照傳進來的（加入順序），我排第一；不依數量排序 */
export function buildContributions<P extends Person>(
  members: readonly P[],
  tasks: readonly Task[],
  myId: string | null,
): Contribution<P>[] {
  const names = new Map(members.map((m) => [m.id, m.displayName]));
  return [...members]
    .sort((a, b) => Number(b.id === myId) - Number(a.id === myId))
    .map((member) => {
      const row: Contribution<P> = { member, tasks: [] };
      for (const task of tasks) {
        const mine = task.assignees.find((a) => a.memberId === member.id);
        if (!mine) continue;
        const partners = task.assignees
          .filter((a) => a.memberId !== member.id)
          .map((a) => names.get(a.memberId) ?? "未知組員");
        row.tasks.push({ title: task.title, part: partners.length ? mine.part : null, partners });
      }
      return row;
    });
}

// ---------- 期末確認的貢獻表：同一份清單換成每人一張卡片 ----------

const KINDS = [
  ["owner", "負責"],
  ["help", "幫忙"],
  ["takeover", "接手"],
  ["coordination", "協調"],
] as const;

export type ReviewedSection = {
  label: string;
  entries: { key: string; title: string; done: boolean; part: string | null; partners: string[] }[];
};

/** 這個人在清單裡的項目，依種類分組；沒有的種類不列 */
export function reviewedSections(
  items: readonly ContributionItem[],
  memberId: string,
  names: ReadonlyMap<string, string>,
): ReviewedSection[] {
  return KINDS.map(([kind, label]) => ({
    label,
    entries: items.flatMap((i) => {
      const mine = i.kind === kind && i.people.find((p) => p.memberId === memberId);
      if (!mine) return [];
      const partners = i.people
        .filter((p) => p.memberId !== memberId)
        .map((p) => names.get(p.memberId) ?? "已退出的組員");
      return [{ key: i.key, title: i.title, done: i.done, part: mine.part, partners }];
    }),
  })).filter((s) => s.entries.length > 0);
}
