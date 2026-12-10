// 「誰比較有空」：給紅色方案的輸入用（AI 不自己判斷誰有空）。owner：D（Week 3，spec-changes #44）
// 純函式（random 當參數傳入）。測試：tests/unit/availability.test.ts
//
// 排序：
// 1. 手上沒有沒完工的任務（全部完工，或本來就沒有任務）的人優先
// 2. 其次是剩下工作量少的人：還沒完工的任務，每項算「100 − 目前進度」再加總
// 3. 一樣的話隨機，不要每次都先排同一個人
// 這個數字只用來排順序，不顯示給任何人看（貢獻不做分數）。

export type AvailabilityTask = {
  assigneeIds: readonly string[];
  progress: number; // 0–100
};

export type Availability = {
  memberId: string;
  /** 手上還沒完工的任務數 */
  openTasks: number;
  /** 剩下的工作量（每項 100 − 進度的加總） */
  remaining: number;
};

export function rankAvailability(
  memberIds: readonly string[],
  tasks: readonly AvailabilityTask[],
  exclude: readonly string[] = [],
  random: () => number = Math.random,
): Availability[] {
  const skip = new Set(exclude);
  const rows = new Map<string, Availability>();
  for (const id of memberIds) {
    if (!skip.has(id) && !rows.has(id)) rows.set(id, { memberId: id, openTasks: 0, remaining: 0 });
  }
  for (const t of tasks) {
    if (t.progress >= 100) continue;
    for (const id of new Set(t.assigneeIds)) {
      const row = rows.get(id);
      if (!row) continue;
      row.openTasks += 1;
      row.remaining += 100 - Math.max(0, t.progress);
    }
  }
  const tie = new Map([...rows.keys()].map((id) => [id, random()]));
  return [...rows.values()].sort(
    (a, b) =>
      Number(a.openTasks > 0) - Number(b.openTasks > 0) ||
      a.remaining - b.remaining ||
      tie.get(a.memberId)! - tie.get(b.memberId)!,
  );
}
