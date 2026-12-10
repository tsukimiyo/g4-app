// owner: A | Mock-only milestone division, isolated by mid. Never stores real leases.
import { z } from "zod";
import fixture from "@/mocks/milestones.json";
import members from "@/mocks/members.json";
import { id } from "@/lib/schemas/common";
import { Milestone } from "@/lib/schemas/week2";
import { DraftTask } from "@/lib/schemas/division";
import { Week2Draft } from "@/lib/schemas/week2-division";
import { CheckinProgress } from "@/lib/schemas/week2-checkins";
import type { FrequencyInput } from "@/lib/schemas/api";
import type { ManualProject } from "./manual-draft";
import {
  createFrequencyWindow,
  frequencyTaskChanged,
  frequencyWindowLocked,
  resolveMockFrequency,
} from "./frequency-window";

const MockFrequencyWindow = z.object({
  expiresAt: z.number().finite(),
  suggestedDays: z
    .number()
    .int()
    .refine((value) => [1, 3, 7].includes(value)),
  autoApplied: z.boolean(),
});

export const MockMilestoneInfo = Milestone.pick({
  id: true,
  name: true,
  startDate: true,
  endDate: true,
});
export type MockMilestoneInfo = z.infer<typeof MockMilestoneInfo>;
const MockAssignee = z.object({ memberId: id, part: z.string().nullable().optional() });
const MockTask = z
  .object({
    id,
    milestoneId: id.optional(),
    title: z.string().min(1),
    deadline: z.iso.date(),
    progress: CheckinProgress.default(0),
    assigneeIds: z.array(id).optional(),
    assignees: z.array(MockAssignee).optional(),
    reportEveryDays: z.number().int().min(1).max(14).nullable().optional(),
    reportTime: z.string().optional(),
  })
  .refine((task) => task.assigneeIds !== undefined || task.assignees !== undefined);
const MockFixture = z
  .object({
    milestones: z.array(MockMilestoneInfo.extend({ tasks: z.array(MockTask).optional() })),
    tasks: z.array(MockTask).optional(),
  })
  .refine(
    (value) => !value.tasks || value.tasks.every((task) => Boolean(task.milestoneId)),
    "Mock 任務缺少 Milestone ID",
  );
const MockSnapshot = z.object({
  draft: Week2Draft,
  progress: z.record(z.string(), CheckinProgress),
  frequencyWindows: z.record(z.string(), MockFrequencyWindow).optional(),
});
type MockSnapshot = z.infer<typeof MockSnapshot>;
const mockProject: ManualProject = {
  teamName: "第 4 組",
  finalDeadline: members.finalDeadline,
  members: members.members,
};
export const MOCK_WEEK2_CHANGED = "g4-app:demo:week2-division-changed";
const key = (kind: string, mid: string) => `g4-app:demo:week2-${kind}:${mid}`;

function readJson(storageKey: string): unknown {
  const raw = sessionStorage.getItem(storageKey);
  return raw ? (JSON.parse(raw) as unknown) : undefined;
}

// A newly created mock milestone can be registered by the detail page's action links.
export function registerMockMilestoneScope(info: MockMilestoneInfo) {
  const parsed = MockMilestoneInfo.parse(info);
  sessionStorage.setItem(key("scope", parsed.id), JSON.stringify(parsed));
}

export function readMockMilestoneContext(mid: string) {
  const parsed = MockFixture.parse(fixture);
  const registered = MockMilestoneInfo.safeParse(readJson(key("scope", mid)));
  const entry = parsed.milestones.find((m) => m.id === mid);
  // Compatibility with the STEP 7–9 reference implementation's additions store.
  const additions = z.array(MockMilestoneInfo).safeParse(readJson("g4-app:demo:week2-milestones"));
  const milestone =
    entry ??
    (registered.success && registered.data.id === mid ? registered.data : undefined) ??
    (additions.success ? additions.data.find((m) => m.id === mid) : undefined);
  if (!milestone) throw new Error("找不到此 Mock Milestone，請從詳細頁重新進入。");
  const rawTasks = parsed.tasks
    ? parsed.tasks.filter((task) => task.milestoneId === mid)
    : (entry?.tasks ?? []);
  const draftTasks = rawTasks.map((task) =>
    DraftTask.parse({
      key: task.id,
      taskId: task.id,
      title: task.title,
      deadline: task.deadline,
      deadlineText: null,
      assignees:
        task.assignees?.map((a) => ({ memberId: a.memberId, part: a.part ?? null })) ??
        task.assigneeIds?.map((memberId) => ({ memberId, part: null })) ??
        [],
      evidence: [],
      confidence: null,
      reportEveryDays: task.reportEveryDays ?? null,
      reportTime: (task.reportTime ?? "21:00").slice(0, 5),
    }),
  );
  return {
    milestone: MockMilestoneInfo.parse(milestone),
    project: mockProject,
    draftTasks,
    progress: Object.fromEntries(rawTasks.map((task) => [task.id, task.progress])),
  };
}

function readSnapshot(kind: "active" | "draft", mid: string): MockSnapshot | null {
  const raw = readJson(key(kind, mid));
  if (raw === undefined) return null;
  const parsed = MockSnapshot.parse(raw);
  if (
    parsed.draft.milestoneId !== mid ||
    parsed.draft.projectId !== members.projectId ||
    parsed.draft.status !== kind
  ) {
    throw new Error("Mock 草稿範圍不正確。");
  }
  return parsed;
}

function writeSnapshot(kind: "active" | "draft", mid: string, snapshot: MockSnapshot) {
  sessionStorage.setItem(key(kind, mid), JSON.stringify(MockSnapshot.parse(snapshot)));
  if (kind === "active") window.dispatchEvent(new Event(MOCK_WEEK2_CHANGED));
}

function syncMockFrequencyWindows(
  mid: string,
  snapshot: MockSnapshot,
  now = Date.now(),
): MockSnapshot {
  const frequencyWindows = { ...snapshot.frequencyWindows };
  let changed = !snapshot.frequencyWindows;
  const activatedAt = Date.parse(snapshot.draft.updatedAt);
  const tasks = snapshot.draft.tasks.map((task) => {
    let window = frequencyWindows[task.key];
    if (!window && task.deadline) {
      window = createFrequencyWindow(task.deadline, activatedAt);
      changed = true;
    }
    if (!window) return task;
    const resolved = resolveMockFrequency(task, window, now);
    frequencyWindows[task.key] = resolved.window;
    if (resolved.task !== task) changed = true;
    return resolved.task;
  });
  if (!changed) return snapshot;
  const next = { ...snapshot, draft: { ...snapshot.draft, tasks }, frequencyWindows };
  writeSnapshot("active", mid, next);
  return next;
}

export function loadMockWeek2Active(mid: string): MockSnapshot {
  const existing = readSnapshot("active", mid);
  if (existing) return syncMockFrequencyWindows(mid, existing);
  const context = readMockMilestoneContext(mid);
  const draft = Week2Draft.parse({
    id: crypto.randomUUID(),
    projectId: members.projectId,
    milestoneId: mid,
    version: 1,
    source: "manual",
    importId: null,
    status: "active",
    tasks: context.draftTasks,
    openQuestions: [],
    updatedAt: new Date().toISOString(),
  });
  const snapshot = { draft, progress: context.progress };
  return syncMockFrequencyWindows(mid, snapshot);
}

export function openMockWeek2Draft(mid: string): Week2Draft {
  const existing = readSnapshot("draft", mid);
  if (existing) return existing.draft;
  const active = loadMockWeek2Active(mid);
  const draft = Week2Draft.parse({
    ...active.draft,
    id: crypto.randomUUID(),
    version: active.draft.version + 1,
    status: "draft",
    updatedAt: new Date().toISOString(),
  });
  writeSnapshot("draft", mid, { draft, progress: active.progress });
  return draft;
}

export function saveMockWeek2Draft(draft: Week2Draft, tasks: DraftTask[]) {
  const existing = readSnapshot("draft", draft.milestoneId);
  if (!existing || existing.draft.id !== draft.id || existing.draft.updatedAt !== draft.updatedAt)
    throw new Error("Mock 草稿已變更，請重新進入。");
  const next = Week2Draft.parse({
    ...draft,
    tasks,
    updatedAt: new Date(Math.max(Date.now(), Date.parse(draft.updatedAt) + 1)).toISOString(),
  });
  writeSnapshot("draft", draft.milestoneId, { draft: next, progress: existing.progress });
  return next;
}

export function activateMockWeek2Draft(draft: Week2Draft) {
  const current = readSnapshot("draft", draft.milestoneId);
  if (!current || current.draft.id !== draft.id || current.draft.updatedAt !== draft.updatedAt)
    throw new Error("Mock 草稿已變更。");
  const active = loadMockWeek2Active(draft.milestoneId);
  const tasks = draft.tasks.map((task) => {
    const previous = active.draft.tasks.find((t) => t.taskId === task.taskId && t.taskId !== null);
    return DraftTask.parse({
      ...task,
      taskId: task.taskId ?? crypto.randomUUID(),
      reportEveryDays: previous?.reportEveryDays ?? null,
      reportTime: previous?.reportTime ?? "21:00",
    });
  });
  const next = Week2Draft.parse({
    ...draft,
    tasks,
    status: "active",
    updatedAt: new Date().toISOString(),
  });
  const progress = Object.fromEntries(
    tasks.map((task) => [task.taskId!, active.progress[task.taskId!] ?? 0]),
  );
  const activatedAt = Date.parse(next.updatedAt);
  const frequencyWindows = Object.fromEntries(
    tasks.flatMap((task) => {
      if (!task.deadline) return [];
      const previous = active.draft.tasks.find(
        (t) => t.taskId === task.taskId && t.taskId !== null,
      );
      const previousWindow = previous && active.frequencyWindows?.[previous.key];
      const window =
        previous && previousWindow && !frequencyTaskChanged(previous, task)
          ? previousWindow
          : createFrequencyWindow(task.deadline, activatedAt);
      return [[task.key, window] as const];
    }),
  );
  writeSnapshot("active", draft.milestoneId, { draft: next, progress, frequencyWindows });
  sessionStorage.removeItem(key("draft", draft.milestoneId));
  return next;
}

export function saveMockWeek2Frequency(
  mid: string,
  taskKey: string,
  memberId: string,
  input: FrequencyInput,
) {
  const snapshot = loadMockWeek2Active(mid);
  const task = snapshot.draft.tasks.find((t) => t.key === taskKey);
  if (!task || !task.assignees.some((a) => a.memberId === memberId))
    throw new Error("只有任務負責人可以設定回報頻率。");
  if (frequencyWindowLocked(snapshot.frequencyWindows?.[taskKey], Date.now())) {
    throw new Error("設定期限已過，無法再修改。");
  }
  const tasks = snapshot.draft.tasks.map((t) =>
    t.key === taskKey ? DraftTask.parse({ ...t, ...input }) : t,
  );
  const frequencyWindows = { ...snapshot.frequencyWindows };
  const window = frequencyWindows[taskKey];
  if (window) frequencyWindows[taskKey] = { ...window, autoApplied: false };
  writeSnapshot("active", mid, {
    ...snapshot,
    draft: { ...snapshot.draft, tasks },
    frequencyWindows,
  });
}

/** Mock-only test tool: expire the current windows without waiting 24 hours. */
export function expireMockWeek2FrequencyWindows(mid: string) {
  const snapshot = loadMockWeek2Active(mid);
  const now = Date.now();
  const frequencyWindows = Object.fromEntries(
    Object.entries(snapshot.frequencyWindows ?? {}).map(([taskKey, window]) => [
      taskKey,
      { ...window, expiresAt: Math.min(window.expiresAt, now) },
    ]),
  );
  const next = { ...snapshot, frequencyWindows };
  writeSnapshot("active", mid, next);
  return syncMockFrequencyWindows(mid, next, now);
}

// For the accepted Milestone views: overlay a saved mock active version, not an unfinished draft.
export function getSavedMockWeek2Tasks(mid: string) {
  const snapshot = readSnapshot("active", mid);
  if (!snapshot) return null;
  return snapshot.draft.tasks.map((task) => ({
    id: task.taskId!,
    milestoneId: mid,
    title: task.title,
    deadline: task.deadline!,
    progress: snapshot.progress[task.taskId!] ?? 0,
    assigneeIds: task.assignees.map((assignee) => assignee.memberId),
  }));
}

// owner: A | Update the same active Mock progress consumed by Milestone and Dashboard.
export function saveMockWeek2Checkin(
  mid: string,
  taskId: string,
  memberId: string,
  progress: number,
  rereport = false,
) {
  const snapshot = loadMockWeek2Active(mid);
  const task = snapshot.draft.tasks.find((item) => item.taskId === taskId);
  if (!task || !task.assignees.some((assignee) => assignee.memberId === memberId)) {
    throw new Error("只有生效任務的負責人可以回報。");
  }
  if (snapshot.progress[taskId] === 100 && !rereport) throw new Error("任務已完工。");
  writeSnapshot("active", mid, {
    ...snapshot,
    progress: { ...snapshot.progress, [taskId]: CheckinProgress.parse(progress) },
  });
}

/** Mock help acceptance updates the same active task used by reports and Milestones. */
export function joinMockWeek2Task(mid: string, taskId: string, memberId: string) {
  const snapshot = loadMockWeek2Active(mid);
  const task = snapshot.draft.tasks.find((item) => item.taskId === taskId);
  if (!task || snapshot.progress[taskId] === 100) throw new Error("此任務已不存在或已完工。");
  if (!members.members.some((member) => member.id === memberId)) throw new Error("找不到組員。");
  if (task.assignees.some((a) => a.memberId === memberId)) return;
  const updated = DraftTask.parse({
    ...task,
    assignees: [...task.assignees, { memberId, part: null }],
  });
  writeSnapshot("active", mid, {
    ...snapshot,
    draft: {
      ...snapshot.draft,
      tasks: snapshot.draft.tasks.map((item) => (item.taskId === taskId ? updated : item)),
    },
  });
}
