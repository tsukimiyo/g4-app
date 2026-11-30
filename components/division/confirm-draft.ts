// owner：A（W1）
// STEP 18：全組確認頁資料讀取與確認 API。

import { ApiErrorBody, ConfirmInput, ConfirmResult } from "@/lib/schemas/api";

import { DivisionDraft, DraftWithWarnings } from "@/lib/schemas/division";

import { id } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/client";

import {
  loadManualProject,
  loadSavedDraft,
  readDemoManualTasks,
  type ManualProject,
} from "./manual-draft";

import { readDemoTranscriptTasks } from "./speaker-mapping";

import { readDemoConfirmationTasks } from "./demo-confirmation";

import mockDraftJson from "@/mocks/division-draft.json";

// ======================================================
// 型別
// ======================================================

export type MemberConfirmationResult = "confirmed" | "change_requested" | "waiting";

export type MemberConfirmation = {
  memberId: string;
  result: MemberConfirmationResult;
  comment: string | null;
};

export type ConfirmationData = {
  project: ManualProject;
  draft: DivisionDraft;
  currentMemberId: string;
  confirmations: MemberConfirmation[];
  isDemo: boolean;
};

export type ConfirmationProgress = {
  confirmed: number;
  total: number;
  remaining: number;
  percentage: number;
};

export class DraftConfirmError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);

    this.name = "DraftConfirmError";
    this.code = code;
    this.status = status;
  }
}

// ======================================================
// 確認進度
// ======================================================

export function getConfirmationProgress(data: ConfirmationData): ConfirmationProgress {
  const total = data.project.members.length;

  const confirmed = data.project.members.filter((member) =>
    data.confirmations.some(
      (confirmation) => confirmation.memberId === member.id && confirmation.result === "confirmed",
    ),
  ).length;

  return {
    confirmed,
    total,
    remaining: Math.max(0, total - confirmed),
    percentage: total > 0 ? Math.round((confirmed / total) * 100) : 0,
  };
}

export function getMemberConfirmation(
  data: ConfirmationData,
  memberId: string,
): MemberConfirmation {
  return (
    data.confirmations.find((confirmation) => confirmation.memberId === memberId) ?? {
      memberId,
      result: "waiting",
      comment: null,
    }
  );
}

// ======================================================
// 正式確認資料
// ======================================================

export async function loadConfirmationData(
  pid: string,
  draftId?: string,
): Promise<ConfirmationData> {
  if (!id.safeParse(pid).success) {
    throw new Error("專題 ID 不正確。");
  }

  if (draftId && !id.safeParse(draftId).success) {
    throw new Error("草稿 ID 不正確。");
  }

  const db = createClient();

  const { data: authData, error: authError } = await db.auth.getUser();

  if (authError || !authData.user) {
    throw new Error("請先登入，再查看全組確認進度。");
  }

  const { data: currentMember, error: memberError } = await db
    .from("members")
    .select("id")
    .eq("project_id", pid)
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (memberError) {
    throw new Error("無法讀取目前組員身分。");
  }

  if (!currentMember) {
    throw new Error("你尚未加入這個專題，無法確認分工。");
  }

  let selectedDraftId = draftId;

  if (!selectedDraftId) {
    const { data: pendingDraft, error: pendingError } = await db
      .from("division_drafts")
      .select("id")
      .eq("project_id", pid)
      .eq("status", "pending")
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingError) {
      throw new Error("無法讀取待確認草稿。");
    }

    if (pendingDraft) {
      selectedDraftId = pendingDraft.id;
    } else {
      const { data: latestDraft, error: latestError } = await db
        .from("division_drafts")
        .select("id")
        .eq("project_id", pid)
        .in("status", ["draft", "active"])
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestError) {
        throw new Error("無法讀取最新分工草稿。");
      }

      if (!latestDraft) {
        throw new Error("目前沒有可查看的分工草稿，請先建立分工。");
      }

      selectedDraftId = latestDraft.id;
    }
  }

  const [project, draft] = await Promise.all([
    loadManualProject(pid),
    loadSavedDraft(pid, selectedDraftId),
  ]);

  if (!project.members.some((member) => member.id === currentMember.id)) {
    throw new Error("目前登入者不在專題組員名單中。");
  }

  const { data: confirmationRows, error: confirmationError } = await db
    .from("division_confirmations")
    .select("member_id,result,comment")
    .eq("draft_id", draft.id);

  if (confirmationError) {
    throw new Error("無法讀取全組確認紀錄，請重新整理後再試。");
  }

  const confirmations: MemberConfirmation[] = project.members.map((member) => {
    const row = confirmationRows?.find((confirmation) => confirmation.member_id === member.id);

    if (row?.result === "confirmed") {
      return {
        memberId: member.id,
        result: "confirmed",
        comment: null,
      };
    }

    if (row?.result === "change_requested") {
      return {
        memberId: member.id,
        result: "change_requested",
        comment: row.comment,
      };
    }

    return {
      memberId: member.id,
      result: "waiting",
      comment: null,
    };
  });

  return {
    project,
    draft,
    currentMemberId: currentMember.id,
    confirmations,
    isDemo: false,
  };
}

// ======================================================
// Mock 資料
// ======================================================

export async function loadDemoConfirmationData(
  source?: string,
  draftId?: string,
): Promise<ConfirmationData> {
  const project = await loadManualProject("demo");

  const initialDraft = DraftWithWarnings.parse(mockDraftJson).draft;

  const firstMember = project.members[0];

  const currentMember = project.members[1] ?? firstMember;

  if (!firstMember || !currentMember) {
    throw new Error("Mock 組員資料不完整。");
  }

  // STEP 18.5：
  // 固定 Mock 使用分工調整頁送出的任務快照。

  let tasks =
    source === "mock" ? (readDemoConfirmationTasks() ?? initialDraft.tasks) : initialDraft.tasks;

  // 手動分工 Mock 使用既有暫存。

  if (source === "manual") {
    tasks = readDemoManualTasks();
  }

  // 逐字稿分工 Mock 使用既有暫存。

  if (source === "txt") {
    if (!draftId) {
      throw new Error("未指定 Mock 逐字稿草稿。");
    }

    tasks = readDemoTranscriptTasks(draftId);
  }

  const draft = DivisionDraft.parse({
    ...initialDraft,
    id: draftId && id.safeParse(draftId).success ? draftId : initialDraft.id,
    source: source === "manual" ? "manual" : "txt",
    importId: source === "manual" ? null : initialDraft.importId,
    tasks,
    status: "pending",
  });

  return {
    project,
    draft,
    currentMemberId: currentMember.id,
    confirmations: project.members.map((member) => ({
      memberId: member.id,
      result: member.id === firstMember.id ? "confirmed" : "waiting",
      comment: null,
    })),
    isDemo: true,
  };
}

// ======================================================
// Mock 確認操作
// ======================================================

export function applyDemoConfirmation(
  data: ConfirmationData,
  input: ConfirmInput,
): ConfirmationData {
  if (!data.isDemo) {
    throw new Error("正式草稿不可使用 Mock 確認操作。");
  }

  if (data.draft.status !== "pending") {
    throw new Error("只有等待確認中的草稿可以操作。");
  }

  const validatedInput = ConfirmInput.parse(input);

  if (validatedInput.result === "change_requested" && !validatedInput.comment.trim()) {
    throw new Error("請填寫修改原因。");
  }

  if (validatedInput.result === "change_requested") {
    return {
      ...data,
      draft: {
        ...data.draft,
        status: "draft",
      },
      confirmations: data.confirmations.map((confirmation) => {
        if (confirmation.memberId === data.currentMemberId) {
          return {
            ...confirmation,
            result: "change_requested",
            comment: validatedInput.comment.trim(),
          };
        }

        if (confirmation.result === "confirmed") {
          return {
            ...confirmation,
            result: "waiting",
            comment: null,
          };
        }

        return confirmation;
      }),
    };
  }

  const nextData: ConfirmationData = {
    ...data,
    confirmations: data.confirmations.map((confirmation) =>
      confirmation.memberId === data.currentMemberId
        ? {
            ...confirmation,
            result: "confirmed",
            comment: null,
          }
        : confirmation,
    ),
  };

  const progress = getConfirmationProgress(nextData);

  if (progress.total > 0 && progress.confirmed === progress.total) {
    return {
      ...nextData,
      draft: {
        ...nextData.draft,
        status: "active",
      },
    };
  }

  return nextData;
}

// ======================================================
// 正式 API 錯誤
// ======================================================

function formatConfirmationError(code: string, fallback: string): string {
  switch (code) {
    case "DRAFT_NOT_FOUND":
      return "找不到這份分工草稿。";

    case "DRAFT_LOCKED":
      return "草稿狀態已變更，請重新整理確認目前狀態。";

    case "DRAFT_CHANGED":
      return "草稿已被其他組員更新，請重新整理。";

    case "DRAFT_OUTDATED":
      return "已有更新版本的分工生效，請重新載入。";

    case "DRAFT_INVALID":
      return "草稿資料已不完整，請提出修改後重新送出。";

    case "NOT_MEMBER":
      return "你不是此專題的組員，無法確認分工。";

    case "VALIDATION_FAILED":
      return fallback || "輸入資料不正確。";

    default:
      return fallback || "分工確認失敗。";
  }
}

// ======================================================
// POST /api/drafts/[did]/confirm
// ======================================================

export async function confirmDivisionDraft(
  draftId: string,
  input: ConfirmInput,
  fetcher: typeof fetch = fetch,
): Promise<ConfirmResult> {
  const validId = id.safeParse(draftId);

  if (!validId.success) {
    throw new DraftConfirmError("草稿 ID 不正確。", "INVALID_DRAFT_ID", 0);
  }

  const normalizedInput =
    input.result === "change_requested"
      ? {
          ...input,
          comment: input.comment.trim(),
        }
      : input;

  const parsedInput = ConfirmInput.safeParse(normalizedInput);

  if (!parsedInput.success) {
    throw new DraftConfirmError("請確認輸入內容，修改原因須為 1～200 字。", "VALIDATION_FAILED", 0);
  }

  let response: Response;

  try {
    response = await fetcher(`/api/drafts/${encodeURIComponent(validId.data)}/confirm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(parsedInput.data),
    });
  } catch {
    throw new DraftConfirmError(
      "網路連線失敗，無法確認操作是否成功，請重新整理。",
      "NETWORK_ERROR",
      0,
    );
  }

  if (response.status === 501) {
    throw new DraftConfirmError("確認 API 尚未啟用。", "NOT_IMPLEMENTED", 501);
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new DraftConfirmError(
      "伺服器回傳格式不正確，請重新整理確認狀態。",
      "INVALID_RESPONSE",
      response.status,
    );
  }

  if (!response.ok) {
    const parsedError = ApiErrorBody.safeParse(payload);

    if (parsedError.success) {
      const { code, message } = parsedError.data.error;

      throw new DraftConfirmError(formatConfirmationError(code, message), code, response.status);
    }

    throw new DraftConfirmError(
      `分工確認失敗（HTTP ${response.status}）。`,
      "CONFIRM_FAILED",
      response.status,
    );
  }

  const parsedResult = ConfirmResult.safeParse(payload);

  if (!parsedResult.success) {
    throw new DraftConfirmError(
      "確認結果格式不正確，請重新整理。",
      "INVALID_RESPONSE",
      response.status,
    );
  }

  const result = parsedResult.data;

  if (result.total < 1 || result.confirmed < 0 || result.confirmed > result.total) {
    throw new DraftConfirmError(
      "確認人數資料不正確，請重新整理。",
      "INVALID_CONFIRM_STATUS",
      response.status,
    );
  }

  if (result.status === "active" && result.confirmed !== result.total) {
    throw new DraftConfirmError(
      "分工生效狀態與確認人數不一致。",
      "INVALID_CONFIRM_STATUS",
      response.status,
    );
  }

  if (
    parsedInput.data.result === "change_requested" &&
    (result.status !== "draft" || result.confirmed !== 0)
  ) {
    throw new DraftConfirmError(
      "草稿退回狀態不正確，請重新整理。",
      "INVALID_CONFIRM_STATUS",
      response.status,
    );
  }

  if (
    parsedInput.data.result === "confirmed" &&
    (result.status === "draft" || result.confirmed < 1)
  ) {
    throw new DraftConfirmError(
      "確認結果與草稿狀態不一致，請重新整理。",
      "INVALID_CONFIRM_STATUS",
      response.status,
    );
  }

  return result;
}
