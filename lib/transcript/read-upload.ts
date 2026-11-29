// 上傳的逐字稿檔案 → 文字。owner：D
// 純函式（只用 Web 標準的 File / TextDecoder），由 POST /api/projects/[pid]/imports 呼叫。
// 測試：tests/unit/read-upload.test.ts

/** 檔案上限 2 MB（docs/implementation-plan.md「Week 1 共用規格 → 1. 逐字稿 .txt 格式」） */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export type UploadErrorCode = "FILE_MISSING" | "NOT_TXT" | "FILE_TOO_LARGE" | "NOT_UTF8";

export type ReadUploadResult =
  | { ok: true; text: string }
  | { ok: false; status: 400 | 413 | 415; code: UploadErrorCode; message: string };

/**
 * 檢查順序（先擋便宜的，最後才讀內容）：
 * 1. 不是檔案（表單沒有 file 欄位、或是一般文字欄位）→ 400 FILE_MISSING
 * 2. 副檔名不是 .txt（不分大小寫）→ 415 NOT_TXT。只看副檔名，不看 MIME：
 *    Windows / 手機回報的 MIME 不一致（常常是空字串或 application/octet-stream）
 * 3. 超過 2 MB → 413 FILE_TOO_LARGE
 * 4. 用 TextDecoder('utf-8', { fatal: true }) 解碼；不是合法 UTF-8（例如 Big5）→ 400 NOT_UTF8
 *    BOM 由 TextDecoder 自動去掉
 */
export async function readUpload(file: FormDataEntryValue | null): Promise<ReadUploadResult> {
  if (!(file instanceof File)) {
    return fail(400, "FILE_MISSING", "請選擇要上傳的 .txt 檔案");
  }
  if (!/\.txt$/i.test(file.name)) {
    return fail(415, "NOT_TXT", "只支援 .txt 檔案");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return fail(413, "FILE_TOO_LARGE", "檔案超過 2 MB");
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    return { ok: true, text };
  } catch {
    return fail(
      400,
      "NOT_UTF8",
      "檔案不是 UTF-8 編碼，請用記事本「另存新檔」並選擇 UTF-8 後再上傳",
    );
  }
}

function fail(status: 400 | 413 | 415, code: UploadErrorCode, message: string): ReadUploadResult {
  return { ok: false, status, code, message };
}
