// owner: A | Presentation helpers, independent of the database.
export function milestoneSummary(tasks: readonly { progress: number }[]) {
  const total = tasks.length;
  const completed = tasks.filter((task) => task.progress === 100).length;
  return {
    total,
    completed,
    percent: total ? (completed / total) * 100 : 0,
    done: total > 0 && completed === total,
  };
}

export function milestoneStatus(endDate: string, done: boolean, today: string) {
  if (done) return "已完成";
  if (endDate === today) return "今天截止";
  if (endDate < today) return "已逾期";
  return null;
}

export function dateLabel(date: string) {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

// Never display historical or legacy project-level tasks as active milestone tasks.
// The caller must pass only drafts with status = active.
export function selectActiveTasks<T extends { milestone_id: string | null; draft_id: string }>(
  tasks: readonly T[],
  drafts: readonly { id: string; milestone_id: string | null }[],
) {
  const active = new Map(
    drafts
      .filter((draft) => draft.milestone_id !== null)
      .map((draft) => [draft.milestone_id, draft.id]),
  );
  return tasks.filter(
    (task) => task.milestone_id !== null && active.get(task.milestone_id) === task.draft_id,
  );
}
