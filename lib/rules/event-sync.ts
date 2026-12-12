// 「需要協調」寫進 events 表：比對現在該有的事件與表裡已有的事件。owner：D（Week 3，spec-changes #44、#45）
// 純函式。測試：tests/unit/event-sync.test.ts；資料讀寫在 lib/events/machine.ts
//
// - 每件事有固定的 sourceKey（C 的 events.source_key，同一個專題內唯一）：同一件事不會開兩次，
//   結束後也不會因為情況還在就重新開
// - 同一項任務同時只開一件事件：已經有進行中的，新的情況先不開（等那件結束、情況還在才開）
// - 情況自己消失了（補回報、完工、重新回報、改截止日、任務不在生效分工裡）而且還沒人出來協調、
//   也還沒採用方案 → 自動結束；有人協調中就交給協調結束投票
// - 開始時間 = 情況發生的時間，但最多往前算 1 小時：排程每 5 分鐘跑一次，超過 1 小時代表剛上線
//   或時光機一次跳過去的舊問題，從現在起算，不會一出現就轉紅色或寄信
// - 「求助沒人接」由 C 的求助 RPC 自己開事件，這裡不新增也不自動結束

export type DReason = "disputed" | "missed" | "report_missed" | "deadline_passed" | "check_missed";

export type EventCandidate = {
  projectId: string;
  taskId: string;
  reason: DReason;
  sourceKey: string;
  startedAt: number;
  involvedMemberIds: string[];
};

export type ExistingEvent = {
  id: string;
  projectId: string;
  taskId: string;
  sourceKey: string;
  reason: string;
  /** resolved_at 或 emailed_at 有值 */
  terminal: boolean;
  coordinatorId: string | null;
  adoptedProposalId: string | null;
};

export const START_BACKDATE_LIMIT_MS = 60 * 60 * 1000;

const D_REASONS: ReadonlySet<string> = new Set([
  "disputed",
  "missed",
  "report_missed",
  "deadline_passed",
  "check_missed",
]);

const taskKey = (projectId: string, taskId: string) => `${projectId}:${taskId}`;
const eventKey = (projectId: string, sourceKey: string) => `${projectId}:${sourceKey}`;

export function planEventSync(
  candidates: readonly EventCandidate[],
  existing: readonly ExistingEvent[],
  now: number,
): { resolve: string[]; insert: EventCandidate[] } {
  const current = new Set(candidates.map((c) => eventKey(c.projectId, c.sourceKey)));
  const resolve = existing
    .filter(
      (e) =>
        !e.terminal &&
        D_REASONS.has(e.reason) &&
        e.coordinatorId === null &&
        e.adoptedProposalId === null &&
        !current.has(eventKey(e.projectId, e.sourceKey)),
    )
    .map((e) => e.id);
  const resolved = new Set(resolve);

  const known = new Set(existing.map((e) => eventKey(e.projectId, e.sourceKey)));
  const busy = new Set(
    existing
      .filter((e) => !e.terminal && !resolved.has(e.id))
      .map((e) => taskKey(e.projectId, e.taskId)),
  );
  const insert: EventCandidate[] = [];
  for (const c of [...candidates].sort((a, b) => a.startedAt - b.startedAt)) {
    const task = taskKey(c.projectId, c.taskId);
    if (known.has(eventKey(c.projectId, c.sourceKey)) || busy.has(task)) continue;
    busy.add(task);
    insert.push({ ...c, startedAt: Math.max(c.startedAt, now - START_BACKDATE_LIMIT_MS) });
  }
  return { resolve, insert };
}
