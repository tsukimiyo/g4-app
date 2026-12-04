// 逐字稿 → 分工草稿的整條流程。owner：E；由 POST /api/imports/[iid]/extract 呼叫（D 串接）。
import "server-only";
import { nanoid } from "nanoid";
import { demoCacheKey, readDemoCache, remapCachedOutput } from "@/lib/agent/demo-cache";
import { formatMessageLines } from "@/lib/agent/format-transcript";
import { generateStructured, LlmError, MODELS } from "@/lib/agent/llm";
import {
  buildExtractDivisionUserMessage,
  EXTRACT_DIVISION_PROMPT_VERSION,
  EXTRACT_DIVISION_SYSTEM,
  type MilestoneContext,
} from "@/lib/agent/prompts/extract-division";
import { LlmDivisionOutput } from "@/lib/agent/schemas/extract-division";
import { toDraftTasks } from "@/lib/agent/to-draft-tasks";
import { serverEnv } from "@/lib/env";
import type { DraftTask } from "@/lib/schemas/division";
import type { TranscriptMessage } from "@/lib/schemas/transcript";

export type ExtractDivisionInput = {
  messages: TranscriptMessage[];
  members: { id: string; name: string }[];
  finalDeadline: string;
  meetingDate: string;
  /** W2：給了就把 Milestone 名稱與起訖日放進 prompt（取代專題最終截止日） */
  milestone?: MilestoneContext | null;
};

export type ExtractDivisionResult = {
  tasks: DraftTask[];
  openQuestions: string[];
  llmRaw: unknown; // 存進 division_drafts.llm_raw，方便除錯與 eval
  fromCache: boolean;
};

/** 轉換前的 LLM 輸出；eval 存快取時要用（組員 id 還沒被過濾） */
export type ExtractDivisionDetailedResult = ExtractDivisionResult & {
  output: LlmDivisionOutput;
};

/**
 * 步驟：
 * 1. 把 messages 格式化成 "[#idx MM/DD HH:MM 名字] 內容"（memberId 為 null 的非組員也要保留，當作上下文）
 * 2. LLM_USE_CACHE=1 時改讀 eval/cache-demo/<key>.json（demo 備案）；找不到對應的快取就照常呼叫 LLM
 * 3. 呼叫 generateStructured({ model: MODELS.sonnet, schema: LlmDivisionOutput, ... })
 *    - PARSE_FAILED 重試一次；再失敗丟出 LlmError，由 API 回 502，前端提示改走手動分配
 *    - 其他錯誤（拒答、截斷、網路、沒有 API key）直接丟出，不重試
 * 4. toDraftTasks() 過濾與補欄位
 * 5.（12/2 之後）超過約 30k tokens 時依時段切塊（lib/transcript/chunk.ts），各自抽取再合併
 */
export async function extractDivision(input: ExtractDivisionInput): Promise<ExtractDivisionResult> {
  const { output: _output, ...result } = await extractDivisionDetailed(input);
  return result;
}

export async function extractDivisionDetailed(
  input: ExtractDivisionInput,
  { useCache = serverEnv.llmUseCache() }: { useCache?: boolean } = {},
): Promise<ExtractDivisionDetailedResult> {
  const finish = (
    output: LlmDivisionOutput,
    llmRaw: unknown,
    fromCache: boolean,
  ): ExtractDivisionDetailedResult => ({
    tasks: toDraftTasks(output, {
      memberIds: new Set(input.members.map((m) => m.id)),
      messageCount: input.messages.length,
      newKey: () => nanoid(),
    }),
    openQuestions: output.openQuestions,
    llmRaw,
    fromCache,
    output,
  });

  if (useCache) {
    const key = demoCacheKey(input.messages, input.meetingDate);
    const cached = await readDemoCache(key);
    if (cached) {
      const output = remapCachedOutput(cached, input.members, input.messages);
      return finish(output, { fromCache: true, key, promptVersion: cached.promptVersion }, true);
    }
  }

  const user = buildExtractDivisionUserMessage({
    members: input.members,
    finalDeadline: input.finalDeadline,
    milestone: input.milestone,
    meetingDate: input.meetingDate,
    messageLines: formatMessageLines(input.messages, input.members, input.meetingDate),
  });
  const call = () =>
    generateStructured({
      model: MODELS.sonnet,
      system: EXTRACT_DIVISION_SYSTEM,
      user,
      schema: LlmDivisionOutput,
    });

  let response: Awaited<ReturnType<typeof call>>;
  try {
    response = await call();
  } catch (err) {
    if (!(err instanceof LlmError && err.reason === "PARSE_FAILED")) throw err;
    response = await call();
  }

  return finish(
    response.data,
    {
      promptVersion: EXTRACT_DIVISION_PROMPT_VERSION,
      provider: response.provider,
      model: response.model,
      message: response.raw,
    },
    false,
  );
}
