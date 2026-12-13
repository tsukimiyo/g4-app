// owner：A（W1）
// STEP 19：回報頻率資料讀取、規則建議與 API 串接。

import { z } from "zod";

import { ApiErrorBody, FrequencyInput } from "@/lib/schemas/api";

import { DivisionDraft, DraftTask, Assignee } from "@/lib/schemas/division";

import { id, ymd } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/client";
import { todayInTaipei, toHm } from "@/lib/time";

import {
  DEFAULT_REPORT_TIME,
  FREQUENCY_EDIT_MS,
  suggestFrequency,
} from "@/lib/rules/suggest-frequency";

import { loadManualProject, type ManualProject } from "./manual-draft";

import type { FrequencyWindow } from "./frequency-window";
import type { ConfirmationData } from "./confirm-draft";
import { loadMockWeek2Active, readMockMilestoneContext } from "./week2-mock-division";

// ======================================================
// 型別
// ======================================================

export type FrequencyTask = {
  key: string;
  taskId: string | null;
  title: string;
  deadline: string;
  assignees: Assignee[];
  reportEveryDays: number | null;
  reportTime: string;
  frequencyWindow?: FrequencyWindow;
};

export type FrequencyData = {
  project: ManualProject;
  draftId: string;
  version: number;
  currentMemberId: string;
  tasks: FrequencyTask[];
  isDemo: boolean;
};

const TaskFrequencyResult = FrequencyInput.extend({
  id,
  projectId: id,
  draftId: id,
});

export type TaskFrequencyResult = z.infer<typeof TaskFrequencyResult>;

export class FrequencyError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);

    this.name = "FrequencyError";
    this.code = code;
    this.status = status;
  }
}

// ======================================================
// 頻率顯示及建議
// ======================================================

export function formatFrequency(days: number | null): string {
  if (days === null) {
    return "尚未設定";
  }

  if (days === 7) return "每週";
  if (days === 14) return "每 2 週";
  return `每 ${days} 天`;
}

export function getSuggestedFrequency(
  task: Pick<FrequencyTask, "deadline">,
  today = todayInTaipei(),
): FrequencyInput {
  return suggestFrequency(task.deadline, today);
}

export function canEditFrequency(task: FrequencyTask, memberId: string): boolean {
  return task.assignees.some((assignee) => assignee.memberId === memberId);
}

// ======================================================
// 正式資料讀取
// ======================================================

export async function loadFrequencyData(
  pid: string,
  requestedDraftId?: string,
  milestoneId?: string,
): Promise<FrequencyData> {
  if (!id.safeParse(pid).success) {
    throw new Error("專題 ID 不正確。");
  }

  if (requestedDraftId && !id.safeParse(requestedDraftId).success) {
    throw new Error("草稿 ID 不正確。");
  }

  if (milestoneId && !id.safeParse(milestoneId).success) throw new Error("Milestone ID 不正確。");

  const db = createClient();

  const { data: authData, error: authError } = await db.auth.getUser();

  if (authError || !authData.user) {
    throw new Error("請先登入，再設定回報頻率。");
  }

  const [memberResult, activeResult] = await Promise.all([
    db
      .from("members")
      .select("id")
      .eq("project_id", pid)
      .eq("user_id", authData.user.id)
      .maybeSingle(),

    (() => {
      const query = db
        .from("division_drafts")
        .select("id,version")
        .eq("project_id", pid)
        .eq("status", "active");
      return (milestoneId ? query.eq("milestone_id", milestoneId) : query.is("milestone_id", null))
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle();
    })(),
  ]);

  if (memberResult.error) {
    throw new Error("無法讀取目前組員身分。");
  }

  if (!memberResult.data) {
    throw new Error("你尚未加入此專題。");
  }

  if (activeResult.error) {
    throw new Error("無法讀取正式分工版本。");
  }

  const activeDraft = activeResult.data;

  if (!activeDraft) {
    throw new Error(
      milestoneId ? "此 Milestone 尚無已生效的任務。" : "目前沒有已生效的分工，請先完成全組確認。",
    );
  }

  if (requestedDraftId && requestedDraftId !== activeDraft.id) {
    throw new Error("這份分工不是目前生效的版本，請查看最新分工。");
  }

  const [project, taskResult] = await Promise.all([
    loadManualProject(pid),

    db
      .from("tasks")
      .select("id,title,deadline,report_every_days,report_time,created_at")
      .eq("project_id", pid)
      .eq("draft_id", activeDraft.id)
      .order("created_at")
      .order("id"),
  ]);

  if (taskResult.error) {
    throw new Error("無法讀取正式任務。");
  }

  const taskRows = taskResult.data ?? [];

  if (taskRows.length === 0) {
    throw new Error("目前生效的分工沒有任何任務。");
  }

  const taskIds = taskRows.map((task) => task.id);

  const { data: assigneeRows, error: assigneeError } = await db
    .from("task_assignees")
    .select("task_id,member_id,part")
    .in("task_id", taskIds);

  if (assigneeError) {
    throw new Error("無法讀取任務負責人。");
  }

  const tasks: FrequencyTask[] = taskRows.map((task) => {
    // report_every_days 為 null = 負責人還沒儲存過；頁面會顯示 suggestFrequency() 的建議，
    // 要按儲存才算完成（spec-changes #27）
    const frequency =
      task.report_every_days === null
        ? { reportEveryDays: null, reportTime: toHm(task.report_time) }
        : FrequencyInput.parse({
            reportEveryDays: task.report_every_days,
            reportTime: toHm(task.report_time),
          });

    return {
      key: task.id,
      taskId: task.id,
      title: task.title,
      deadline: ymd.parse(task.deadline),

      assignees: Assignee.array().parse(
        (assigneeRows ?? [])
          .filter((assignee) => assignee.task_id === task.id)
          .map((assignee) => ({
            memberId: assignee.member_id,
            part: assignee.part,
          })),
      ),

      reportEveryDays: frequency.reportEveryDays,

      reportTime: frequency.reportTime ?? DEFAULT_REPORT_TIME,

      // 12/13：分工生效（任務建立）後 24 小時內可以改，之後鎖住（API 也會擋）。
      // 資料庫在生效時已先套用建議頻率，所以 autoApplied 一律 false（不是「時間到才自動套用」）
      frequencyWindow: {
        expiresAt: Date.parse(task.created_at) + FREQUENCY_EDIT_MS,
        suggestedDays: suggestFrequency(task.deadline, todayInTaipei()).reportEveryDays,
        autoApplied: false,
      },
    };
  });

  return {
    project,
    draftId: activeDraft.id,
    version: activeDraft.version,
    currentMemberId: memberResult.data.id,
    tasks,
    isDemo: false,
  };
}

// ======================================================
// Mock 生效資料交接
// ======================================================

const DEMO_FREQUENCY_KEY = "g4-app:demo:active-frequency";

const DemoFrequencySnapshot = z.object({
  draft: DivisionDraft,
  currentMemberId: id,
});

export function writeDemoFrequencySnapshot(
  data: ConfirmationData,
  storage: Pick<Storage, "setItem"> = sessionStorage,
): void {
  if (!data.isDemo) {
    throw new Error("正式資料不可儲存至 Mock 暫存。");
  }

  if (data.draft.status !== "active") {
    throw new Error("尚未完成全組確認。");
  }

  const snapshot = DemoFrequencySnapshot.parse({
    draft: data.draft,
    currentMemberId: data.currentMemberId,
  });

  storage.setItem(DEMO_FREQUENCY_KEY, JSON.stringify(snapshot));
}

export async function loadDemoFrequencyData(
  storage: Pick<Storage, "getItem"> = sessionStorage,
): Promise<FrequencyData> {
  const raw = storage.getItem(DEMO_FREQUENCY_KEY);

  if (!raw) {
    throw new Error("尚未建立模擬生效分工，請先完成 Mock 全組確認。");
  }

  const snapshot = DemoFrequencySnapshot.parse(JSON.parse(raw));

  if (snapshot.draft.status !== "active") {
    throw new Error("模擬分工尚未正式生效。");
  }

  const project = await loadManualProject("demo");

  if (!project.members.some((member) => member.id === snapshot.currentMemberId)) {
    throw new Error("模擬組員身分不正確。");
  }

  const tasks: FrequencyTask[] = snapshot.draft.tasks.map((task) => {
    if (!task.deadline) {
      throw new Error(`任務「${task.title}」缺少截止日期。`);
    }

    return {
      key: task.key,
      taskId: task.taskId,
      title: task.title,
      deadline: task.deadline,
      assignees: task.assignees,

      reportEveryDays: task.reportEveryDays,

      reportTime: task.reportTime || DEFAULT_REPORT_TIME,
    };
  });

  return {
    project,
    draftId: snapshot.draft.id,
    version: snapshot.draft.version,
    currentMemberId: snapshot.currentMemberId,
    tasks,
    isDemo: true,
  };
}

// ======================================================
// Mock 頻率儲存
// ======================================================

export function saveDemoTaskFrequency(
  taskKey: string,
  memberId: string,
  input: FrequencyInput,
  storage: Pick<Storage, "getItem" | "setItem"> = sessionStorage,
): void {
  const validated = FrequencyInput.parse(input);

  const raw = storage.getItem(DEMO_FREQUENCY_KEY);

  if (!raw) {
    throw new Error("找不到模擬生效分工。");
  }

  const snapshot = DemoFrequencySnapshot.parse(JSON.parse(raw));

  if (snapshot.draft.status !== "active") {
    throw new Error("模擬分工尚未生效。");
  }

  const task = snapshot.draft.tasks.find((item) => item.key === taskKey);

  if (!task) {
    throw new Error("找不到模擬任務。");
  }

  if (!task.assignees.some((assignee) => assignee.memberId === memberId)) {
    throw new Error("只有任務負責人可以設定回報頻率。");
  }

  const tasks = snapshot.draft.tasks.map((item): DraftTask =>
    item.key === taskKey
      ? DraftTask.parse({
          ...item,
          ...validated,
        })
      : item,
  );

  storage.setItem(
    DEMO_FREQUENCY_KEY,
    JSON.stringify({
      ...snapshot,

      draft: {
        ...snapshot.draft,
        tasks,
      },
    }),
  );
}

// ======================================================
// 正式 Frequency API
// ======================================================

export async function saveTaskFrequency(
  taskId: string,
  input: FrequencyInput,
  fetcher: typeof fetch = fetch,
): Promise<TaskFrequencyResult> {
  const validId = id.safeParse(taskId);

  if (!validId.success) {
    throw new FrequencyError("任務 ID 不正確。", "INVALID_TASK_ID", 0);
  }

  const parsedInput = FrequencyInput.safeParse(input);

  if (
    !parsedInput.success ||
    (input.reportTime !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.reportTime))
  ) {
    throw new FrequencyError("回報頻率或時間不正確。", "VALIDATION_FAILED", 0);
  }

  let response: Response;

  try {
    response = await fetcher(`/api/tasks/${encodeURIComponent(validId.data)}/frequency`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(parsedInput.data),
    });
  } catch {
    throw new FrequencyError(
      "網路連線失敗，無法確認頻率是否已儲存，請重新整理。",
      "NETWORK_ERROR",
      0,
    );
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new FrequencyError(
      "伺服器回傳格式不正確，請重新整理。",
      "INVALID_RESPONSE",
      response.status,
    );
  }

  if (!response.ok) {
    const parsedError = ApiErrorBody.safeParse(payload);

    if (parsedError.success) {
      const { code, message } = parsedError.data.error;

      throw new FrequencyError(message, code, response.status);
    }

    throw new FrequencyError(
      `回報頻率儲存失敗（HTTP ${response.status}）。`,
      "SAVE_FAILED",
      response.status,
    );
  }

  const result = TaskFrequencyResult.safeParse(payload);

  if (!result.success || result.data.id !== taskId) {
    throw new FrequencyError(
      "回報頻率回傳結果不正確，請重新整理。",
      "INVALID_RESPONSE",
      response.status,
    );
  }

  return result.data;
}

// Week 2 mock data stays isolated by milestone.
export async function loadMockMilestoneFrequencyData(
  mid: string,
  requestedDraftId?: string,
): Promise<FrequencyData> {
  const { project } = readMockMilestoneContext(mid);
  const { draft, frequencyWindows } = loadMockWeek2Active(mid);
  if (requestedDraftId && requestedDraftId !== draft.id)
    throw new Error("這份分工不是目前生效的版本。");
  return {
    project,
    draftId: draft.id,
    version: draft.version,
    currentMemberId: project.members[0]!.id,
    isDemo: true,
    tasks: draft.tasks.map((task) => ({
      key: task.key,
      taskId: task.taskId,
      title: task.title,
      deadline: ymd.parse(task.deadline),
      assignees: task.assignees,
      reportEveryDays: task.reportEveryDays,
      reportTime: task.reportTime,
      frequencyWindow: frequencyWindows?.[task.key],
    })),
  };
}
