// 協調摘要的 LLM 輸出 schema。owner：E
// 長度等嚴格檢查放在 formatCoordinationSummary()（lib/agent/clean-summaries.ts）
// 三部分照 Week 3 分工文件：問題是什麼、討論出的做法、還沒決定的事
import { z } from "zod";

export const LlmCoordinationSummary = z.object({
  problem: z.string(),
  approach: z.array(z.string()),
  undecided: z.array(z.string()),
});
export type LlmCoordinationSummary = z.infer<typeof LlmCoordinationSummary>;
