// 依逐字稿「修改」目前的分工草稿，而不是重新產生一整份。owner：E
// 用在 W2：Milestone 已經有草稿或生效中的任務時，匯入新的逐字稿（或重試同一份）不會把同樣的任務再追加一次。
// 呼叫端（API）負責讀出目前的草稿任務、把結果整份寫回草稿；這裡不碰資料庫。
import "server-only";
import { nanoid } from "nanoid";
import { applyRevision, shortKey, type CurrentDraft } from "@/lib/agent/apply-revision";
import { formatMessageLines } from "@/lib/agent/format-transcript";
import { generateStructured, LlmError, MODELS } from "@/lib/agent/llm";
import type { MilestoneContext } from "@/lib/agent/prompts/extract-division";
import {
  buildReviseDivisionUserMessage,
  REVISE_DIVISION_PROMPT_VERSION,
  REVISE_DIVISION_SYSTEM,
} from "@/lib/agent/prompts/revise-division";
import { LlmChunkOutput } from "@/lib/agent/schemas/extract-division-chunk";
import type { DraftTask } from "@/lib/schemas/division";
import type { TranscriptMessage } from "@/lib/schemas/transcript";

export type ReviseDivisionInput = {
  /** 目前草稿（或生效中）的任務與待釐清問題；順序會保留 */
  current: CurrentDraft;
  messages: TranscriptMessage[];
  members: { id: string; name: string }[];
  finalDeadline: string;
  meetingDate: string;
  milestone?: MilestoneContext | null;
};

export type ReviseDivisionResult = {
  /** 整份新清單：原本的任務（順序不變，沒改到的原樣保留）＋最後面的新任務 */
  tasks: DraftTask[];
  openQuestions: string[];
  changedKeys: string[];
  addedKeys: string[];
  llmRaw: unknown;
};

/**
 * 1. 目前的任務依序給短 key（e1、e2…），連同逐字稿送給 LLM
 * 2. LLM 只回 newTasks／updates（LlmChunkOutput）；PARSE_FAILED 重試一次，其他錯誤直接丟出（同 extractDivision）
 * 3. applyRevision() 套回去：沒改到的任務不動、不刪任務、標題相同的新任務併進既有任務
 */
export async function reviseDivision(input: ReviseDivisionInput): Promise<ReviseDivisionResult> {
  const nameById = new Map(input.members.map((m) => [m.id, m.name]));
  const user = buildReviseDivisionUserMessage({
    members: input.members,
    finalDeadline: input.finalDeadline,
    milestone: input.milestone,
    meetingDate: input.meetingDate,
    currentTasks: input.current.tasks.map((t, i) => ({
      key: shortKey(i),
      title: t.title,
      owners: t.assignees.map((a) => ({
        name: nameById.get(a.memberId) ?? a.memberId,
        part: a.part,
      })),
      deadline: t.deadline,
      deadlineText: t.deadlineText,
    })),
    currentOpenQuestions: input.current.openQuestions,
    messageLines: formatMessageLines(input.messages, input.members, input.meetingDate),
  });

  const call = () =>
    generateStructured({
      model: MODELS.sonnet,
      system: REVISE_DIVISION_SYSTEM,
      user,
      schema: LlmChunkOutput,
    });

  let response: Awaited<ReturnType<typeof call>>;
  try {
    response = await call();
  } catch (err) {
    if (!(err instanceof LlmError && err.reason === "PARSE_FAILED")) throw err;
    response = await call();
  }

  const applied = applyRevision(input.current, response.data, {
    memberIds: new Set(input.members.map((m) => m.id)),
    messageIdx: input.messages.map((m) => m.idx),
    newKey: () => nanoid(),
  });

  return {
    ...applied,
    llmRaw: {
      promptVersion: REVISE_DIVISION_PROMPT_VERSION,
      provider: response.provider,
      model: response.model,
      message: response.raw,
    },
  };
}
