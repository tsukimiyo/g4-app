// AI 整理事件聊天室的討論（events.ai_summary）：問題是什麼、討論出的做法、還沒決定的事。owner：E｜spec-changes #44
// 呼叫端讀出事件聊天室訊息後呼叫，把結果寫進 events.ai_summary。這裡不碰資料庫。兩個時機：
// - 協調結束投票過半（ending: "agreed"）
// - 轉紅色時（ending: "red"）：先摘要，再把摘要交給 proposeEventPlans() 的 coordinationSummary
import "server-only";
import { formatCoordinationSummary } from "@/lib/agent/clean-summaries";
import { formatEventChat, type EventChatMessage } from "@/lib/agent/format-event-chat";
import { generateStructured, LlmError, MODELS } from "@/lib/agent/llm";
import {
  buildCoordinationSummaryUserMessage,
  COORDINATION_SUMMARY_SYSTEM,
  type CoordinationEnding,
} from "@/lib/agent/prompts/coordination-summary";
import type { EventReason } from "@/lib/agent/event-card";
import { LlmCoordinationSummary } from "@/lib/agent/schemas/coordination-summary";
import { serverEnv } from "@/lib/env";

export type CoordinationSummaryInput = {
  members: { id: string; name: string }[];
  task: { title: string; assigneeIds: string[]; deadline: string | null };
  reason: EventReason;
  ending: CoordinationEnding;
  chat: EventChatMessage[];
};

/**
 * 回傳要存進 events.ai_summary 的文字；失敗（沒有 API key、拒答、輸出不合格、網路錯誤）一律回 null，
 * 協調照樣結束，畫面不顯示摘要。聊天室沒有人發言時不呼叫 LLM，直接回 null。
 * LLM_USE_CACHE=1（demo、沒有 API key 的組員）時回 null；eval 傳 useCache: false 強制呼叫。
 */
export async function summarizeCoordination(
  input: CoordinationSummaryInput,
  { useCache = serverEnv.llmUseCache() }: { useCache?: boolean } = {},
): Promise<string | null> {
  const chatLines = formatEventChat(input.chat, input.members);
  if (useCache || chatLines.length === 0) return null;

  const nameById = new Map(input.members.map((m) => [m.id, m.name]));
  const call = () =>
    generateStructured({
      model: MODELS.haiku,
      system: COORDINATION_SUMMARY_SYSTEM,
      user: buildCoordinationSummaryUserMessage({
        members: input.members,
        task: {
          title: input.task.title,
          ownerNames: input.task.assigneeIds.map((id) => nameById.get(id) ?? "（已離開）"),
          deadline: input.task.deadline,
        },
        reason: input.reason,
        ending: input.ending,
        chatLines,
      }),
      schema: LlmCoordinationSummary,
      maxTokens: 2000,
    });

  try {
    let response: Awaited<ReturnType<typeof call>>;
    try {
      response = await call();
    } catch (err) {
      if (!(err instanceof LlmError && err.reason === "PARSE_FAILED")) throw err;
      response = await call();
    }
    return formatCoordinationSummary(response.data);
  } catch (err) {
    console.error("summarizeCoordination 失敗，不顯示摘要", err);
    return null;
  }
}
