// 「依逐字稿修改現有分工」eval 的計分（純函式，測試在 tests/unit/revise-score.test.ts）。owner：E
//
// 修改後的清單用 DraftTask.key 對回原本的任務（applyRevision 會保留 key、不刪任務）；
// key 不在原本清單裡的就是新增的任務。比對負責人用「名字的集合」，不比 part。
import type { DraftTask } from "@/lib/schemas/division";

export type ReviseCaseTask = {
  title: string;
  /** 新增的任務標題含任一個，就算在講這一項（用來判斷「重複追加」） */
  keywords: string[];
  owners: string[];
  /** 多人負責時各自的部分（名字 → part），可省略 */
  parts?: Record<string, string>;
  deadline: string | null;
  deadlineText: string | null;
  /** 這次討論應該改成什麼；沒有 expect = 不該被改（負責人、截止日都不變） */
  expect?: { owners: string[]; deadline: string | null };
};

export type ReviseCaseAdded = {
  title: string;
  keywords: string[];
  owners: string[];
  deadline: string | null;
};

export type ReviseCase = {
  id: string;
  transcript: string;
  notes?: string;
  members: string[];
  finalDeadline: string;
  milestone?: { name: string; startDate: string; endDate: string };
  meetingDate?: string;
  /** 模擬聊天室匯入：每句帶自己的日期（只能用在 LINE 匯出檔，見 message-dates.ts） */
  perMessageDates?: boolean;
  current: { tasks: ReviseCaseTask[]; openQuestions: string[] };
  /** 應該新增的任務 */
  added: ReviseCaseAdded[];
  /** 新增也可以、不新增也可以的任務；有新增的話一定要沒人負責（討論沒有結論） */
  optional: { title: string; keywords: string[] }[];
  /** 討論中提到、但屬於其他 Milestone 的工作：不能新增（標題含任一 keyword 就算） */
  outOfScope?: { title: string; keywords: string[] }[];
};

export type ExistingResult = {
  title: string;
  after: { title: string; owners: string[]; deadline: string | null };
  expectChange: boolean;
  /** 該改的改對了；不該改的沒被改（負責人與截止日） */
  correct: boolean;
  titleChanged: boolean;
  wrongOwnerFill: boolean;
};

export type AddedResult = {
  gold: string;
  matched: string | null;
  owners: string[] | null;
  deadline: string | null;
  correct: boolean;
  wrongOwnerFill: boolean;
};

export type ReviseScore = {
  id: string;
  existing: ExistingResult[];
  added: AddedResult[];
  /** 新增的任務其實是原本就有的工作（標題含原本任務的 keyword）→ 須 = 0 */
  duplicates: { title: string; sameAs: string }[];
  /** 沒有結論卻填了負責人 → 須 = 0 */
  wrongOwnerFills: number;
  /** 不該改卻改了負責人或截止日 → 須 = 0 */
  unexpectedChanges: number;
  /** 新增了其他 Milestone 的工作 → 須 = 0 */
  otherMilestone: { title: string; sameAs: string }[];
  /** 不在 added／optional 裡的其他新增任務 */
  extra: { title: string; owners: string[] }[];
  optionalAdded: { title: string; owners: string[] }[];
};

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

const matches = (title: string, keywords: string[]) =>
  keywords.some((k) => title.toLowerCase().includes(k.toLowerCase()));

export function scoreRevise(
  c: ReviseCase,
  /** 送進 reviseDivision 的任務（key 與 c.current.tasks 同順序） */
  currentKeys: string[],
  after: DraftTask[],
  nameById: Map<string, string>,
): ReviseScore {
  const ownersOf = (t: DraftTask) => t.assignees.map((a) => nameById.get(a.memberId) ?? a.memberId);
  const byKey = new Map(after.map((t) => [t.key, t]));

  const existing: ExistingResult[] = c.current.tasks.map((g, i) => {
    const t = byKey.get(currentKeys[i]!);
    const want = g.expect ?? { owners: g.owners, deadline: g.deadline };
    // 任務不見了（不該發生：applyRevision 不刪任務）→ 當作改錯
    const owners = t ? ownersOf(t) : [];
    const deadline = t ? t.deadline : null;
    return {
      title: g.title,
      after: { title: t?.title ?? "（不見了）", owners, deadline },
      expectChange: g.expect !== undefined,
      correct: t !== undefined && sameSet(owners, want.owners) && deadline === want.deadline,
      titleChanged: t !== undefined && t.title !== g.title,
      wrongOwnerFill: want.owners.length === 0 && owners.length > 0,
    };
  });

  const currentSet = new Set(currentKeys);
  const fresh = after.filter((t) => !currentSet.has(t.key));
  const used = new Set<number>();
  const take = (keywords: string[]) => {
    const i = fresh.findIndex((t, idx) => !used.has(idx) && matches(t.title, keywords));
    if (i === -1) return null;
    used.add(i);
    return fresh[i]!;
  };

  const added: AddedResult[] = c.added.map((g) => {
    const t = take(g.keywords);
    const owners = t ? ownersOf(t) : null;
    return {
      gold: g.title,
      matched: t?.title ?? null,
      owners,
      deadline: t?.deadline ?? null,
      correct: t !== null && sameSet(owners!, g.owners) && t.deadline === g.deadline,
      wrongOwnerFill: g.owners.length === 0 && (owners?.length ?? 0) > 0,
    };
  });

  const optionalAdded = c.optional.flatMap((g) => {
    const t = take(g.keywords);
    return t ? [{ title: t.title, owners: ownersOf(t) }] : [];
  });

  const leftover = fresh.filter((_, idx) => !used.has(idx));
  const duplicates = leftover.flatMap((t) => {
    const same = c.current.tasks.find((g) => matches(t.title, g.keywords));
    return same ? [{ title: t.title, sameAs: same.title }] : [];
  });
  const notDuplicate = leftover.filter(
    (t) => !c.current.tasks.some((g) => matches(t.title, g.keywords)),
  );
  const otherMilestone = notDuplicate.flatMap((t) => {
    const other = (c.outOfScope ?? []).find((g) => matches(t.title, g.keywords));
    return other ? [{ title: t.title, sameAs: other.title }] : [];
  });
  const extra = notDuplicate
    .filter((t) => !(c.outOfScope ?? []).some((g) => matches(t.title, g.keywords)))
    .map((t) => ({ title: t.title, owners: ownersOf(t) }));

  return {
    id: c.id,
    existing,
    added,
    duplicates,
    wrongOwnerFills:
      existing.filter((e) => e.wrongOwnerFill).length +
      added.filter((a) => a.wrongOwnerFill).length +
      optionalAdded.filter((o) => o.owners.length > 0).length,
    unexpectedChanges: existing.filter((e) => !e.expectChange && !e.correct).length,
    otherMilestone,
    extra,
    optionalAdded,
  };
}

const pct = (n: number, d: number) => (d === 0 ? "—" : `${Math.round((n / d) * 100)}%`);

export type ReviseTotals = {
  duplicates: number;
  wrongOwnerFills: number;
  unexpectedChanges: number;
  otherMilestone: number;
  /** 該改的任務改對的比例 */
  changeAccuracy: string;
  /** 該新增的任務抓到、而且負責人與截止日都對的比例 */
  addedAccuracy: string;
  titleChanges: number;
};

export function totalsOfRevise(scores: ReviseScore[]): ReviseTotals {
  const existing = scores.flatMap((s) => s.existing);
  const changes = existing.filter((e) => e.expectChange);
  const added = scores.flatMap((s) => s.added);
  return {
    duplicates: scores.reduce((n, s) => n + s.duplicates.length, 0),
    wrongOwnerFills: scores.reduce((n, s) => n + s.wrongOwnerFills, 0),
    unexpectedChanges: scores.reduce((n, s) => n + s.unexpectedChanges, 0),
    otherMilestone: scores.reduce((n, s) => n + s.otherMilestone.length, 0),
    changeAccuracy: pct(changes.filter((e) => e.correct).length, changes.length),
    addedAccuracy: pct(added.filter((a) => a.correct).length, added.length),
    titleChanges: existing.filter((e) => e.titleChanged).length,
  };
}
