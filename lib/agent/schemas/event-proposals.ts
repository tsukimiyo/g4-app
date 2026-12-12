// 紅色事件「3 個方案」的 schema。owner：E｜spec-changes #44、#45
//
// 兩層：
// - LlmEventProposals：LLM 的輸出，刻意寫得寬鬆（structured outputs 不一定支援 zod 的限制），
//   由 cleanEventProposals()（lib/agent/clean-event-proposals.ts）整理成 EventProposalContent
// - EventProposalContent：存進 events.ai_proposals 的每一個方案（C 的 publish_week3_proposals 只檢查 id），
//   B 的方案卡讀它顯示，D 採用時用 applyEventProposal() 把它套到目前的分工、再過 validateDivision
// 每個方案依情境的範本 a、b、c 各一個（lib/agent/proposal-templates.ts）。
import { z } from "zod";
import { Assignee } from "@/lib/schemas/division";

const LlmOwner = z.object({ memberId: z.string(), part: z.string().nullable() });

export const LlmEventProposals = z.object({
  proposals: z.array(
    z.object({
      /** 依照哪個範本（a、b、c） */
      template: z.enum(["a", "b", "c"]),
      title: z.string(),
      summary: z.string(),
      /** 縮小範圍時去掉了什麼；沒有縮小填 null */
      dropped: z.string().nullable(),
      changes: z.array(
        z.object({
          /** "problem" = 出問題的任務；"new" = 新增一項；其他任務用它的 key（例如 "t2"） */
          target: z.string(),
          /** 既有任務：null = 不改標題；new：必填 */
          title: z.string().nullable(),
          /** 改動後的完整負責人；null = 不改 */
          owners: z.array(LlmOwner).nullable(),
          /** YYYY-MM-DD；null = 不改（新任務 = 沒有截止日） */
          deadline: z.string().nullable(),
        }),
      ),
    }),
  ),
});
export type LlmEventProposals = z.infer<typeof LlmEventProposals>;

export const EventProposalChange = z.object({
  /** 要改的既有任務；null = 新增的任務 */
  taskId: z.string().nullable(),
  /** 新任務一定有；既有任務 null = 不改 */
  title: z.string().min(1).max(40).nullable(),
  /** 改動後的完整負責人；null = 不改（新任務一定有，而且至少一人） */
  assignees: z.array(Assignee).nullable(),
  /** YYYY-MM-DD；null = 不改（新任務 = 沒有截止日） */
  deadline: z.string().nullable(),
});
export type EventProposalChange = z.infer<typeof EventProposalChange>;

export const EventProposalContent = z.object({
  id: z.string().min(1).max(200),
  /** 範本 id，例如 absent_co_owner（lib/agent/proposal-templates.ts） */
  template: z.string(),
  /** 範本名稱，例如「加共同負責」，方案卡上顯示 */
  templateLabel: z.string(),
  /** 方案名稱，例如「宥廷一起負責使用者測試」 */
  title: z.string().min(1),
  /** 一兩句說明：改了什麼、代價是什麼 */
  summary: z.string(),
  /** 縮小範圍時去掉的部分；沒有 = null */
  dropped: z.string().nullable(),
  changes: z.array(EventProposalChange).min(1),
});
export type EventProposalContent = z.infer<typeof EventProposalContent>;
