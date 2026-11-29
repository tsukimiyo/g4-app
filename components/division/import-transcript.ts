import { ApiErrorBody, ImportResult } from "@/lib/schemas/api";
import { TranscriptParseError } from "@/lib/schemas/transcript";
import { parseTxt } from "@/lib/transcript/parse-txt";

export const MAX_TRANSCRIPT_BYTES = 2 * 1024 * 1024;

export function validateTranscriptFile(file: Pick<File, "name" | "size">): void {
  if (!file.name.toLowerCase().endsWith(".txt")) {
    throw new Error("僅支援 .txt 文字檔案，請重新選擇。");
  }

  if (file.size > MAX_TRANSCRIPT_BYTES) {
    throw new Error("檔案大小不可超過 2 MB。");
  }

  if (file.size === 0) {
    throw new Error("檔案內容為空，請重新選擇。");
  }
}

export function formatTranscriptError(error: TranscriptParseError): string {
  switch (error.reason) {
    case "NO_MESSAGE_BEFORE_LINE":
      return `第 ${error.line} 行格式不正確，請確認發言者與訊息格式。`;

    case "NO_MESSAGES":
      return "找不到有效的討論訊息，請確認逐字稿內容。";

    case "NAME_TOO_LONG":
      return `第 ${error.line} 行的發言者名稱超過 20 字。`;

    case "NOT_UTF8":
      return "檔案不是有效的 UTF-8 編碼，請轉換編碼後重新選擇。";
  }
}

export async function inspectTranscriptFile(file: File) {
  validateTranscriptFile(file);

  let buffer: ArrayBuffer;

  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new Error("無法讀取檔案，請重新選擇。");
  }

  let text: string;

  try {
    text = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(buffer);
  } catch {
    throw new Error("檔案不是有效的 UTF-8 編碼，請轉換編碼後重新選擇。");
  }

  if (!text.trim()) {
    throw new Error("檔案內容為空，請重新選擇。");
  }

  const result = parseTxt(text);

  if (!result.ok) {
    throw new Error(formatTranscriptError(result.error));
  }

  return result;
}

export async function uploadTranscriptFile(
  pid: string,
  file: File,
  fetcher: typeof fetch = fetch,
): Promise<ImportResult> {
  validateTranscriptFile(file);

  const body = new FormData();
  body.append("file", file);

  let response: Response;

  try {
    response = await fetcher(`/api/projects/${encodeURIComponent(pid)}/imports`, {
      method: "POST",
      body,
    });
  } catch {
    throw new Error("網路連線失敗，請確認網路後再試一次。");
  }

  if (response.status === 501) {
    throw new Error("正式匯入 API 尚未完成，目前只能進行本機解析測試。");
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new Error("伺服器回傳格式不正確，請稍後再試。");
  }

  if (!response.ok) {
    const parsedError = ApiErrorBody.safeParse(payload);

    if (parsedError.success) {
      const details = TranscriptParseError.safeParse(parsedError.data.error.details);

      if (details.success) {
        throw new Error(formatTranscriptError(details.data));
      }

      throw new Error(parsedError.data.error.message);
    }

    throw new Error(`匯入失敗（HTTP ${response.status}）。`);
  }

  const result = ImportResult.safeParse(payload);

  if (!result.success) {
    throw new Error("匯入結果不符合資料格式，請聯絡開發者。");
  }

  return result.data;
}
