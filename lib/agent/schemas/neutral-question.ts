// 疑問改寫的 LLM 輸出 schema。owner：E
// 長度等嚴格檢查放在 cleanNeutralQuestion()（lib/agent/clean-neutral-question.ts）
import { z } from "zod";

export const LlmNeutralQuestionOutput = z.object({
  question: z.string(),
});
export type LlmNeutralQuestionOutput = z.infer<typeof LlmNeutralQuestionOutput>;
