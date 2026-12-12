// 期末貢獻整理（每人一段）與「幫我更新貢獻表」。owner：E｜spec-changes #44
// 呼叫端（B 的貢獻表、C 的 API）用 GET /api/projects/[pid]/contributions 的資料呼叫；
// 結果是「草稿」，要全組確認才算數（不能把草稿當作已確認成果，見 docs/phase67-handoff.md）。這裡不碰資料庫。
import "server-only";
import { cleanContributionSummaries } from "@/lib/agent/clean-summaries";
import { generateStructured, LlmError, MODELS } from "@/lib/agent/llm";
import {
  buildContributionSummaryUserMessage,
  CONTRIBUTION_SUMMARY_PROMPT_VERSION,
  CONTRIBUTION_SUMMARY_SYSTEM,
} from "@/lib/agent/prompts/contribution-summary";
import { LlmContributionSummaries } from "@/lib/agent/schemas/contribution-summary";
import type { ContributionsResponse } from "@/lib/schemas/week3-contributions";

const KIND_TEXT = {
  owner: "負責完成",
  help: "幫忙",
  takeover: "接手",
  coordination: "協調",
} as const;

export type ContributionSummaryInput = {
  /** GET /api/projects/[pid]/contributions 的 members */
  members: ContributionsResponse["members"];
  /** taskId → 任務標題（紀錄的 content 沒寫任務名稱時補上） */
  taskTitles?: Map<string, string>;
  /** 「幫我更新貢獻表」：目前的段落（memberId → 文字）與組員打的修改要求 */
  update?: { current: { memberId: string; text: string }[]; instruction: string } | null;
};

export type ContributionSummaryResult = {
  /** 名單順序；LLM 漏掉的人不在裡面（畫面顯示「還沒有整理」） */
  summaries: { memberId: string; text: string }[];
  llmRaw: unknown;
};

/** 失敗直接丟錯（按鈕觸發，畫面顯示「整理失敗，請再試一次」）；PARSE_FAILED 重試一次 */
export async function summarizeContributions(
  input: ContributionSummaryInput,
): Promise<ContributionSummaryResult> {
  const nameById = new Map(input.members.map((m) => [m.memberId, m.displayName]));
  const user = buildContributionSummaryUserMessage({
    members: input.members.map((m) => ({
      id: m.memberId,
      name: m.displayName,
      reportCount: m.reportCount,
      reviewCount: m.reviewCount,
      records: m.contributions.map((c) => {
        const title = c.taskId ? input.taskTitles?.get(c.taskId) : undefined;
        const content =
          title && !c.content.includes(title) ? `${c.content}（${title}）` : c.content;
        return `${KIND_TEXT[c.kind]}：${content}`;
      }),
    })),
    current:
      input.update?.current.map((c) => ({
        name: nameById.get(c.memberId) ?? c.memberId,
        text: c.text,
      })) ?? null,
    instruction: input.update?.instruction.trim() || null,
  });

  const call = () =>
    generateStructured({
      model: MODELS.sonnet,
      system: CONTRIBUTION_SUMMARY_SYSTEM,
      user,
      schema: LlmContributionSummaries,
      maxTokens: 8000,
      effort: "low",
    });

  let response: Awaited<ReturnType<typeof call>>;
  try {
    response = await call();
  } catch (err) {
    if (!(err instanceof LlmError && err.reason === "PARSE_FAILED")) throw err;
    response = await call();
  }

  return {
    summaries: cleanContributionSummaries(
      response.data,
      input.members.map((m) => m.memberId),
    ),
    llmRaw: {
      promptVersion: CONTRIBUTION_SUMMARY_PROMPT_VERSION,
      provider: response.provider,
      model: response.model,
      message: response.raw,
    },
  };
}
