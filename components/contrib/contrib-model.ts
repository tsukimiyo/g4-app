// 貢獻表：只列負責了什麼（多人負責時附上一起做的人），不做分數、比例、排行。owner：B（Week 2）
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
