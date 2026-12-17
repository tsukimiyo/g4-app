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

// The bar length remains completed / total, with a continuous palette between task stages.
export function milestoneProgressColor(percent: number) {
  const p = Math.min(100, Math.max(0, percent));
  const stops = [0, 10, 25, 50, 75, 90, 100];
  const upper = stops.findIndex((v) => v >= p);
  if (stops[upper] === p) return `var(--color-progress-${p})`;
  const low = stops[upper - 1]!;
  const high = stops[upper]!;
  const weight = ((p - low) / (high - low)) * 100;
  return `color-mix(in srgb, var(--color-progress-${low}), var(--color-progress-${high}) ${weight}%)`;
}

/** One group per member, including members with no tasks. Shared tasks appear in each group. */
export function groupMilestoneTasks<
  T extends { assigneeIds: readonly string[] },
  M extends { id: string; displayName: string },
>(tasks: readonly T[], members: readonly M[], meId?: string) {
  const groups: { key: string; label: string; member: M | null; tasks: T[] }[] = [];
  const ordered = [...members].sort((a, b) => Number(b.id === meId) - Number(a.id === meId));
  for (const member of ordered) {
    groups.push({
      key: `member:${member.id}`,
      label: member.displayName,
      member,
      tasks: tasks.filter((task) => task.assigneeIds.includes(member.id)),
    });
  }
  const known = new Set(members.map((member) => member.id));
  const unknown = tasks.filter((task) => task.assigneeIds.some((id) => !known.has(id)));
  const unassigned = tasks.filter((task) => task.assigneeIds.length === 0);
  if (unknown.length) groups.push({ key: "unknown", label: "未知組員", member: null, tasks: unknown });
  if (unassigned.length) groups.push({ key: "unassigned", label: "未指派", member: null, tasks: unassigned });
  return groups;
}
