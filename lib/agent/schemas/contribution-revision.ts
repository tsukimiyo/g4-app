// 「依聊天室的討論修改貢獻表」的 schema。owner：E
// 清單（ContributionItem，lib/schemas/week3-contribution-review.ts）由程式保管，LLM 只回「新增」與「改動」，
// 由 applyContributionRevision()（lib/agent/contribution-list.ts）套用。
// 加人、拿掉人分開寫：LLM 漏寫某個人不會害他從清單消失
// LLM 的 schema 刻意寫得寬鬆（structured outputs 不一定支援 zod 的限制），嚴格檢查在套用時做。
import { z } from "zod";

const LlmPerson = z.object({ memberId: z.string(), part: z.string().nullable() });

export const LlmContributionRevision = z.object({
  newItems: z.array(
    z.object({
      kind: z.enum(["owner", "help", "takeover", "coordination"]),
      title: z.string(),
      people: z.array(LlmPerson),
      /** 支持這項新增的訊息編號；沒有就不套用 */
      evidence: z.array(z.number().int()),
    }),
  ),
  updates: z.array(
    z.object({
      key: z.string(),
      /** null = 不改 */
      title: z.string().nullable(),
      /** 要加進這項的人；已經在裡面的人 = 改他負責的部分 */
      addPeople: z.array(LlmPerson),
      /** 要從這項拿掉的人 */
      removeMemberIds: z.array(z.string()),
      evidence: z.array(z.number().int()),
    }),
  ),
  /** 讀完討論後仍然沒有共識的問題 */
  openQuestions: z.array(z.string()),
});
export type LlmContributionRevision = z.infer<typeof LlmContributionRevision>;
