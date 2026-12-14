// 檢查人的「有疑問」→ 中性語氣、不透露身分的一句話。owner：E
// 由 lib/reviews/neutral.ts 的 neutralQuestion() 呼叫（D 的介面）。
import "server-only";
import { cleanNeutralQuestion } from "@/lib/agent/clean-neutral-question";
import { generateStructured, LlmError, MODELS } from "@/lib/agent/llm";
import {
  buildNeutralQuestionUserMessage,
  NEUTRAL_QUESTION_SYSTEM,
  type QuestionedReport,
} from "@/lib/agent/prompts/neutral-question";
import { LlmNeutralQuestionOutput } from "@/lib/agent/schemas/neutral-question";
import { serverEnv } from "@/lib/env";

/**
 * report：被提問的那份回報，只讓 AI 看懂疑問在指什麼；查不到時傳 null。
 * 回傳改寫後的文字；失敗（沒有 API key、拒答、輸出不合格、網路錯誤）一律回 null，
 * 由畫面顯示原文，不讓檢查送不出去。
 * LLM_USE_CACHE=1（demo、沒有 API key 的組員）時不呼叫 LLM，直接回 null；eval 傳 useCache: false 強制呼叫。
 */
export async function rewriteQuestionNeutral(
  question: string,
  report: QuestionedReport | null,
  { useCache = serverEnv.llmUseCache() }: { useCache?: boolean } = {},
): Promise<string | null> {
  if (useCache) return null;

  const call = () =>
    generateStructured({
      model: MODELS.haiku,
      system: NEUTRAL_QUESTION_SYSTEM,
      user: buildNeutralQuestionUserMessage(question, report),
      schema: LlmNeutralQuestionOutput,
      maxTokens: 1000,
    });

  try {
    let response: Awaited<ReturnType<typeof call>>;
    try {
      response = await call();
    } catch (err) {
      if (!(err instanceof LlmError && err.reason === "PARSE_FAILED")) throw err;
      response = await call();
    }
    return cleanNeutralQuestion(response.data.question);
  } catch (err) {
    console.error("rewriteQuestionNeutral 失敗，改顯示原文", err);
    return null;
  }
}
