// 長逐字稿切塊抽取時，每一塊的 LLM 輸出（lib/agent/merge-chunks.ts 套用）。owner：E
//
// 每一塊的 prompt 會附上前面幾塊整理出來的任務（各有 key），LLM 只回這一塊「新增」與「改動」的部分；
// 完整的任務清單由程式保管，LLM 沒提到的任務原樣保留，不會被漏掉或改寫。
// 和 LlmDivisionOutput 一樣刻意寫得寬鬆（structured outputs 不一定支援 zod 的限制），
// 嚴格的檢查在 mergeChunkOutput() 與最後的 toDraftTasks()。
import { z } from "zod";
import { LlmDivisionOutput } from "./extract-division";

const LlmTask = LlmDivisionOutput.shape.tasks.element;

export const LlmChunkOutput = z.object({
  /** 這一塊才出現的任務；evidence 要是這一塊的訊息 */
  newTasks: z.array(LlmTask),
  /** 改動前面已經有的任務；null = 不改 */
  updates: z.array(
    z.object({
      key: z.string(),
      title: z.string().nullable(),
      /** null = 不改；[] = 討論中明確說不做了、變成沒人負責 */
      owners: LlmTask.shape.owners.nullable(),
      /** deadline 與 deadlineText 都是 null = 不改截止日 */
      deadline: z.string().nullable(),
      deadlineText: z.string().nullable(),
      /** 支持這次改動的訊息編號（這一塊裡的）；沒有就不套用 */
      evidence: z.array(z.number().int()),
      confidence: z.enum(["high", "low"]),
    }),
  ),
  /** 讀完這一塊之後仍然沒有結論的問題（完整清單，取代前一塊的） */
  openQuestions: z.array(z.string()),
});
export type LlmChunkOutput = z.infer<typeof LlmChunkOutput>;
