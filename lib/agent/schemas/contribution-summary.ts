// 期末貢獻整理的 LLM 輸出 schema。owner：E
// 嚴格檢查（只留名單上的人、長度、每人一段）放在 cleanContributionSummaries()（lib/agent/clean-summaries.ts）
import { z } from "zod";

export const LlmContributionSummaries = z.object({
  members: z.array(z.object({ memberId: z.string(), text: z.string() })),
});
export type LlmContributionSummaries = z.infer<typeof LlmContributionSummaries>;
