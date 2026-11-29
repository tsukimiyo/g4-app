// owner：A（W1）
// STEP 17：正式送出全組確認 API。

import { ApiErrorBody, ConfirmResult, SubmitRejectedDetails } from "@/lib/schemas/api";

import { id } from "@/lib/schemas/common";

import type { DivisionWarning } from "@/lib/schemas/division";

// ======================================================
// API 錯誤
// ======================================================

export class DraftSubmitError extends Error {
  readonly code: string;

  readonly status: number;

  readonly warnings: DivisionWarning[];

  constructor(message: string, code: string, status: number, warnings: DivisionWarning[] = []) {
    super(message);

    this.name = "DraftSubmitError";
    this.code = code;
    this.status = status;
    this.warnings = warnings;
  }
}

// ======================================================
// 錯誤提示
// ======================================================

function formatSubmitError(code: string, fallback: string): string {
  switch (code) {
    case "MEMBERS_NOT_JOINED":
      return "組員尚未全部加入專題，請先邀請所有組員加入。";

    case "DRAFT_HAS_WARNINGS":
      return "分工仍有警告，請處理所有警告後再送出。";

    case "DRAFT_LOCKED":
      return "草稿已送出確認或已生效，請重新載入草稿確認目前狀態。";

    case "DRAFT_CHANGED":
      return "草稿或專題資料已變更，請重新整理後再試。";

    case "DRAFT_OUTDATED":
      return "已有更新版本的分工生效，請重新建立草稿。";

    case "DRAFT_NOT_FOUND":
      return "找不到這份分工草稿。";

    case "NOT_MEMBER":
      return "你不是這個專題的組員，無法送出確認。";

    default:
      return fallback;
  }
}

// ======================================================
// 正式送出全組確認
// ======================================================

export async function submitDivisionDraft(
  draftId: string,
  fetcher: typeof fetch = fetch,
): Promise<ConfirmResult> {
  // 確認草稿 ID 符合共用規格。

  const validId = id.safeParse(draftId);

  if (!validId.success) {
    throw new DraftSubmitError("草稿編號不正確。", "INVALID_DRAFT_ID", 0);
  }

  let response: Response;

  try {
    response = await fetcher(`/api/drafts/${encodeURIComponent(validId.data)}/submit`, {
      method: "POST",
    });
  } catch {
    throw new DraftSubmitError(
      "網路連線失敗，無法確認草稿是否已送出，請重新載入確認目前狀態。",
      "NETWORK_ERROR",
      0,
    );
  }

  // 尚未部署正式 API。

  if (response.status === 501) {
    throw new DraftSubmitError("正式送出 API 尚未完成或尚未部署。", "NOT_IMPLEMENTED", 501);
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new DraftSubmitError(
      "伺服器回傳格式不正確，請重新載入草稿確認目前狀態。",
      "INVALID_RESPONSE",
      response.status,
    );
  }

  // ====================================================
  // 處理 API 錯誤
  // ====================================================

  if (!response.ok) {
    const parsedError = ApiErrorBody.safeParse(payload);

    if (parsedError.success) {
      const { code, message, details } = parsedError.data.error;

      const parsedDetails = SubmitRejectedDetails.safeParse(details);

      throw new DraftSubmitError(
        formatSubmitError(code, message),
        code,
        response.status,
        parsedDetails.success ? parsedDetails.data.warnings : [],
      );
    }

    throw new DraftSubmitError(
      `送出分工失敗（HTTP ${response.status}），請確認草稿目前狀態後再試。`,
      "SUBMIT_FAILED",
      response.status,
    );
  }

  // ====================================================
  // 驗證成功回應
  // ====================================================

  const result = ConfirmResult.safeParse(payload);

  if (!result.success) {
    throw new DraftSubmitError(
      "送出結果格式不正確，請重新載入草稿確認目前狀態。",
      "INVALID_RESPONSE",
      response.status,
    );
  }

  const { status, confirmed, total } = result.data;

  // 送出成功後必須進入 pending 或 active。

  if (
    status === "draft" ||
    total < 1 ||
    confirmed < 1 ||
    confirmed > total ||
    (status === "active" && confirmed !== total)
  ) {
    throw new DraftSubmitError(
      "伺服器回傳的確認狀態不正確，請重新載入草稿。",
      "INVALID_CONFIRM_STATUS",
      response.status,
    );
  }

  return result.data;
}
