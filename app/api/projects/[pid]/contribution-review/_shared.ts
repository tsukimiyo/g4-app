// owner: D | 期末貢獻表確認 API 共用：錯誤代碼 → HTTP 錯誤
import { ApiError } from "@/lib/api/http";
import { ContributionReviewError } from "@/lib/contrib/review";

export function reviewError(err: unknown): never {
  if (!(err instanceof ContributionReviewError)) throw err;
  switch (err.code) {
    case "NOT_OPEN":
      throw new ApiError(404, "CONTRIB_REVIEW_NOT_OPEN", "專題截止日還沒到，還不能確認貢獻表");
    case "AI_NOT_ALLOWED":
      throw new ApiError(403, "AI_NOT_ALLOWED", "這個聊天室沒有開啟 AI 讀取聊天紀錄");
    case "NO_NEW_MESSAGES":
      throw new ApiError(409, "NO_NEW_MESSAGES", "上次整理之後還沒有新的討論");
    case "STALE":
      throw new ApiError(409, "STALE_CONTRIB_VERSION", "貢獻表剛被更新過，請看最新的版本");
    case "ALREADY_CONFIRMED":
      throw new ApiError(409, "CONTRIB_ALREADY_CONFIRMED", "貢獻表已經確認，不能再修改");
    case "CLOSED":
      throw new ApiError(409, "CONTRIB_REVIEW_CLOSED", "貢獻表已經寄給助教，不能再修改");
    case "EMPTY":
    case "LLM_FAILED":
      throw new ApiError(502, "LLM_FAILED", "AI 整理失敗，請再試一次");
  }
}
