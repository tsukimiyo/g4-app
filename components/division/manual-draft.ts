import { nanoid } from "nanoid";

import { ApiErrorBody, UpdateDraftInput } from "@/lib/schemas/api";
import { DivisionDraft, DraftTask, DraftWithWarnings } from "@/lib/schemas/division";
import { id, ymd } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/client";

import type { DivisionEditorProps } from "./DivisionEditor";

import mockMembersJson from "@/mocks/members.json";

export type ManualMember = DivisionEditorProps["members"][number];

export type ManualProject = {
  teamName: string;
  finalDeadline: string;
  members: ManualMember[];
};

export type ManualTaskInput = {
  title: string;
  memberIds: string[];
  deadline: string;
};

const DEMO_STORAGE_KEY = "g4-app:demo:manual-tasks";

// 新增或修改任務時，檢查是否與其他任務名稱重複。
// 修改任務時排除自己的 key。
export function assertUniqueTaskTitle(
  title: string,
  tasks: Pick<DraftTask, "key" | "title">[],
  editingKey: string | null = null,
): void {
  const normalizedTitle = title.trim();

  const duplicated = tasks.some(
    (task) => task.key !== editingKey && task.title.trim() === normalizedTitle,
  );

  if (duplicated) {
    throw new Error(`任務名稱「${normalizedTitle}」已存在，請使用不同名稱。`);
  }
}

// 進入分工調整前，再檢查整份任務清單。
export function assertUniqueTaskTitles(tasks: Pick<DraftTask, "key" | "title">[]): void {
  const seen = new Set<string>();

  for (const task of tasks) {
    const title = task.title.trim();

    if (seen.has(title)) {
      throw new Error(`任務名稱「${title}」重複，請先修改或刪除重複任務。`);
    }

    seen.add(title);
  }
}

export function buildManualTask(
  input: ManualTaskInput,
  members: ManualMember[],
  finalDeadline: string,
  today: string,
  key = nanoid(),
): DraftTask {
  const title = input.title.trim();

  if (!title) {
    throw new Error("請輸入任務名稱。");
  }

  if (title.length > 40) {
    throw new Error("任務名稱不可超過 40 字。");
  }

  if (input.memberIds.length === 0) {
    throw new Error("請至少選擇一位負責人。");
  }

  const selected = new Set(input.memberIds);
  const allowed = new Set(members.map((member) => member.id));

  if (selected.size !== input.memberIds.length) {
    throw new Error("負責人不可重複。");
  }

  if (input.memberIds.some((memberId) => !allowed.has(memberId))) {
    throw new Error("負責人必須是本專題組員。");
  }

  if (!input.deadline) {
    throw new Error("請設定截止日。");
  }

  if (!ymd.safeParse(input.deadline).success) {
    throw new Error("截止日期格式不正確。");
  }

  const parsedDate = new Date(`${input.deadline}T00:00:00Z`);

  if (
    !Number.isFinite(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== input.deadline
  ) {
    throw new Error("截止日期不存在。");
  }

  if (input.deadline < today) {
    throw new Error("截止日不可早於今天。");
  }

  if (input.deadline > finalDeadline) {
    throw new Error("截止日不可超過專題最終截止日。");
  }

  return DraftTask.parse({
    key,
    taskId: null,
    title,
    assignees: input.memberIds.map((memberId) => ({
      memberId,
      part: null,
    })),
    deadline: input.deadline,
    deadlineText: null,
    evidence: [],
    confidence: null,
    reportEveryDays: null,
    reportTime: "21:00",
  });
}

export async function loadManualProject(pid: string): Promise<ManualProject> {
  if (pid === "demo") {
    return {
      teamName: "第 4 組",
      finalDeadline: mockMembersJson.finalDeadline,
      members: mockMembersJson.members,
    };
  }

  if (!id.safeParse(pid).success) {
    throw new Error("專題 ID 不正確。");
  }

  const db = createClient();

  const [project, members] = await Promise.all([
    db.from("projects").select("team_name,final_deadline").eq("id", pid).maybeSingle(),
    db
      .from("members")
      .select("id,display_name,color")
      .eq("project_id", pid)
      .order("joined_at")
      .order("id"),
  ]);

  if (project.error || members.error) {
    throw new Error("無法讀取專題資料，請稍後再試。");
  }

  if (!project.data || !members.data?.length) {
    throw new Error("找不到專題或組員資料，請確認已登入且已加入專題。");
  }

  return {
    teamName: project.data.team_name,
    finalDeadline: project.data.final_deadline,
    members: members.data.map((member) => ({
      id: member.id,
      displayName: member.display_name,
      color: member.color,
    })),
  };
}

async function requestDraft(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch,
): Promise<DraftWithWarnings> {
  let response: Response;

  try {
    response = await fetcher(url, init);
  } catch {
    throw new Error("網路連線失敗，無法確認草稿是否已儲存。");
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new Error("伺服器回傳格式不正確。");
  }

  if (!response.ok) {
    const error = ApiErrorBody.safeParse(payload);

    throw new Error(
      error.success ? error.data.error.message : `草稿操作失敗（HTTP ${response.status}）。`,
    );
  }

  const parsed = DraftWithWarnings.safeParse(payload);

  if (!parsed.success) {
    throw new Error("草稿回傳結果不符合共用資料格式。");
  }

  return parsed.data;
}

export async function createManualDraft(
  pid: string,
  fetcher: typeof fetch = fetch,
): Promise<DraftWithWarnings> {
  return requestDraft(
    `/api/projects/${encodeURIComponent(pid)}/drafts`,
    {
      method: "POST",
    },
    fetcher,
  );
}

export async function saveManualDraft(
  did: string,
  tasks: DraftTask[],
  fetcher: typeof fetch = fetch,
): Promise<DraftWithWarnings> {
  const input = UpdateDraftInput.parse({ tasks });

  return requestDraft(
    `/api/drafts/${encodeURIComponent(did)}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
    fetcher,
  );
}

export async function loadSavedDraft(pid: string, did: string): Promise<DivisionDraft> {
  if (!id.safeParse(pid).success || !id.safeParse(did).success) {
    throw new Error("草稿或專題 ID 不正確。");
  }

  const db = createClient();

  const { data, error } = await db
    .from("division_drafts")
    .select("id,project_id,version,source,import_id,status,tasks,open_questions")
    .eq("project_id", pid)
    .eq("id", did)
    .maybeSingle();

  if (error || !data) {
    throw new Error("找不到草稿，或你沒有讀取權限。");
  }

  return DivisionDraft.parse({
    id: data.id,
    projectId: data.project_id,
    version: data.version,
    source: data.source,
    importId: data.import_id,
    status: data.status,
    tasks: data.tasks,
    openQuestions: data.open_questions,
  });
}

export function writeDemoManualTasks(
  tasks: DraftTask[],
  storage: Pick<Storage, "setItem"> = sessionStorage,
): void {
  const validated = DraftTask.array().parse(tasks);

  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(validated));
}

export function readDemoManualTasks(
  storage: Pick<Storage, "getItem"> = sessionStorage,
): DraftTask[] {
  const value = storage.getItem(DEMO_STORAGE_KEY);

  if (value === null) {
    throw new Error("找不到手動分工資料，請重新輸入。");
  }

  const tasks = DraftTask.array().parse(JSON.parse(value));

  if (tasks.length === 0) {
    throw new Error("請至少建立一項任務。");
  }

  return tasks;
}
