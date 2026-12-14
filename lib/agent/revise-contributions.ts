// 依「貢獻表確認」聊天室的討論「修改」目前的貢獻表，而不是每次重寫。owner：E
// 作法同 reviseDivision()：LLM 只回新增與改動，程式套用。這裡不碰資料庫；結果是草稿，要過半確認才算數。
// 呼叫端：第一次用 buildContributionList() 建清單；messages 用 chatToTranscript() 轉換，
// 只給上次整理之後的新訊息（沒有新訊息就不要呼叫）。
import "server-only";
import { nanoid } from "nanoid";
import {
  applyContributionRevision,
  type ContributionRevision,
  type CurrentContributions,
} from "@/lib/agent/contribution-list";
import { formatMessageLines } from "@/lib/agent/format-transcript";
import { generateStructured, LlmError, MODELS } from "@/lib/agent/llm";
import {
  buildReviseContributionsUserMessage,
  REVISE_CONTRIBUTIONS_PROMPT_VERSION,
  REVISE_CONTRIBUTIONS_SYSTEM,
} from "@/lib/agent/prompts/revise-contributions";
import { LlmContributionRevision } from "@/lib/agent/schemas/contribution-revision";
import type { TranscriptMessage } from "@/lib/schemas/transcript";

export const REVISE_CONTRIBUTIONS_MAX_TOKENS = 4000;

export type ReviseContributionsInput = {
  current: CurrentContributions;
  messages: TranscriptMessage[];
  members: { id: string; name: string }[];
  /** YYYY-MM-DD；訊息沒有自己的日期時使用 */
  meetingDate: string;
};

export type ReviseContributionsResult = ContributionRevision & { llmRaw: unknown };

/** PARSE_FAILED 重試一次，其他錯誤直接丟出（同 reviseDivision） */
export async function reviseContributions(
  input: ReviseContributionsInput,
): Promise<ReviseContributionsResult> {
  // LLM 看短 key（c1、c2…），回來再換成原本的 key
  const keyOf = new Map(input.current.items.map((item, i) => [`c${i + 1}`, item.key]));
  const user = buildReviseContributionsUserMessage({
    members: input.members,
    items: input.current.items.map((item, i) => ({ ...item, key: `c${i + 1}` })),
    openQuestions: input.current.openQuestions,
    messageLines: formatMessageLines(input.messages, input.members, input.meetingDate),
  });
  const call = () =>
    generateStructured({
      model: MODELS.sonnet,
      system: REVISE_CONTRIBUTIONS_SYSTEM,
      user,
      schema: LlmContributionRevision,
      maxTokens: REVISE_CONTRIBUTIONS_MAX_TOKENS,
      effort: "low",
    });

  let response: Awaited<ReturnType<typeof call>>;
  try {
    response = await call();
  } catch (err) {
    if (!(err instanceof LlmError && err.reason === "PARSE_FAILED")) throw err;
    response = await call();
  }

  const output = {
    ...response.data,
    updates: response.data.updates.flatMap((u) => {
      const key = keyOf.get(u.key);
      return key ? [{ ...u, key }] : [];
    }),
  };
  return {
    ...applyContributionRevision(input.current, output, {
      members: input.members,
      messages: input.messages,
      newKey: () => nanoid(),
    }),
    llmRaw: {
      promptVersion: REVISE_CONTRIBUTIONS_PROMPT_VERSION,
      provider: response.provider,
      model: response.model,
      message: response.raw,
    },
  };
}
