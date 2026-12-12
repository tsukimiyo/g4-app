// 紅色事件：AI 依範本提出 3 個方案（也用在 @AI 更新方案）。owner：E｜spec-changes #44、#45
// 呼叫端（D／C 的 API 或排程）負責：讀出事件、同一個 Milestone 的任務與進度、rankAvailability() 的結果、
// 婉拒過的人、事件聊天室訊息，把結果用 publish_week3_proposals 寫進 events.ai_proposals。這裡不碰資料庫。
//
// 情境（事件原因）決定 3 個範本（lib/agent/proposal-templates.ts），AI 只負責填人、截止日、怎麼拆。
// 「誰有空」用 D 算的排序（lib/rules/availability.ts），AI 不自己判斷；方案只是建議，由全組投票決定。
import "server-only";
import { nanoid } from "nanoid";
import { cleanEventProposals, PROPOSAL_COUNT } from "@/lib/agent/clean-event-proposals";
import { eventSituation, type EventCard, type EventReason } from "@/lib/agent/event-card";
import {
  formatEventChat,
  formatReportHistory,
  type EventChatMessage,
  type ReportHistoryEntry,
} from "@/lib/agent/format-event-chat";
import { generateStructured, LlmError, MODELS } from "@/lib/agent/llm";
import { templateProblems, templatesFor } from "@/lib/agent/proposal-templates";
import {
  buildEventProposalsUserMessage,
  EVENT_PROPOSALS_PROMPT_VERSION,
  EVENT_PROPOSALS_SYSTEM,
} from "@/lib/agent/prompts/event-proposals";
import { LlmEventProposals, type EventProposalContent } from "@/lib/agent/schemas/event-proposals";
import {
  proposalsCacheKey,
  readProposalsCache,
  remapCachedProposals,
  type ProposalsCacheFile,
} from "@/lib/agent/proposals-cache";
import { serverEnv } from "@/lib/env";
import type { Availability } from "@/lib/rules/availability";

export type ProposalTask = {
  taskId: string;
  title: string;
  assigneeIds: string[];
  deadline: string | null;
  /** 0–100 */
  progress: number;
};

export type ProposeEventPlansInput = {
  /** YYYY-MM-DD，專題時間（時光機） */
  today: string;
  members: { id: string; name: string }[];
  milestone: { name: string; startDate: string; endDate: string } | null;
  /** 同一個 Milestone 生效中的任務（含出問題的那項） */
  tasks: ProposalTask[];
  problemTaskId: string;
  reason: EventReason;
  /** 問題任務最近一次回報的近況說明 */
  latestNote?: string | null;
  /** 求助的內容（help_unanswered） */
  helpText?: string | null;
  /**
   * 問題任務的回報與疑問（disputed、missed）：被質疑的回報、疑問、重新回報…依時間。
   * 疑問只傳 reviews.neutral_question（不傳原文與檢查人）。其他原因不用傳。
   */
  reportHistory?: ReportHistoryEntry[];
  /** rankAvailability() 的結果（已排序） */
  availability: Availability[];
  /** 之前 Milestone 做完的任務（判斷誰做過相關的工作）；沒有就不傳 */
  pastTasks?: { title: string; assigneeIds: string[] }[];
  /** 轉紅色前的協調摘要（summarizeCoordination(…, ending: "red") 的結果）；沒有人協調過就不傳 */
  coordinationSummary?: string | null;
  /** 事件聊天室的訊息（@AI 更新方案時必傳） */
  chat?: EventChatMessage[];
  /** @AI 後面的指示（agentMention() 的結果）；第一次提出方案時 null */
  instruction?: string | null;
  /** 目前這一版方案（@AI 更新時） */
  previous?: EventProposalContent[] | null;
  newId?: () => string;
};

export type ProposeEventPlansResult = {
  /** 一定是 3 個（範本 a、b、c 各一），可以直接交給 publish_week3_proposals */
  proposals: EventProposalContent[];
  /** 沒完全照範本的地方（方案 id → 問題）；重試一次後還有就照樣回傳，由全組投票判斷 */
  templateProblems: Record<string, string[]>;
  llmRaw: unknown;
  /** 從 demo 快取讀出來的 */
  fromCache: boolean;
  /** 這次的回應存成 demo 快取的內容（eval --save-cache 用）；從快取讀出來時是 null */
  cacheFile: ProposalsCacheFile | null;
};

/** 事件卡（AI 看到的和組員看到的一樣） */
export function buildEventCard(
  input: Pick<
    ProposeEventPlansInput,
    "members" | "milestone" | "tasks" | "problemTaskId" | "reason" | "latestNote" | "helpText"
  >,
): EventCard {
  const problem = input.tasks.find((t) => t.taskId === input.problemTaskId);
  if (!problem) throw new Error("problemTaskId 不在 tasks 裡");
  const nameById = new Map(input.members.map((m) => [m.id, m.name]));
  return {
    taskTitle: problem.title,
    milestoneName: input.milestone?.name ?? null,
    ownerNames: problem.assigneeIds.map((id) => nameById.get(id) ?? "（已離開）"),
    reason: input.reason,
    stage: "red",
    deadline: problem.deadline,
    progress: problem.progress,
    latestNote: input.latestNote ?? null,
    helpText: input.helpText ?? null,
  };
}

/**
 * 0. LLM_USE_CACHE=1（demo）時先找 eval/cache-demo 的方案快取（lib/agent/proposals-cache.ts）；找不到就照常呼叫 LLM
 * 1. 依事件原因選 3 個範本，組 prompt（事件卡、範本、其他任務、有空順序、協調摘要、聊天室、指示）
 * 2. LLM 回 LlmEventProposals；cleanEventProposals() 依範本各取一個
 * 3. 不到 3 個、輸出壞掉、或有方案沒照範本 → 重試一次，取比較好的那次
 *    （還是不到 3 個就丟 LlmError("PARSE_FAILED")，呼叫端維持原狀，聊天室打 @AI 可以重試）
 */
export async function proposeEventPlans(
  input: ProposeEventPlansInput,
  { useCache = serverEnv.llmUseCache() }: { useCache?: boolean } = {},
): Promise<ProposeEventPlansResult> {
  const card = buildEventCard(input);
  const problem = input.tasks.find((t) => t.taskId === input.problemTaskId)!;
  const templates = templatesFor(eventSituation(input.reason));

  const nameById = new Map(input.members.map((m) => [m.id, m.name]));
  const nameOf = (id: string) => nameById.get(id) ?? "（已離開）";
  // 紅色事件是最後手段：婉拒過求助、說過沒空的人也可以找，只排除原本的負責人
  const blocked = new Set(problem.assigneeIds);
  const otherTasks = input.tasks
    .filter((t) => t.taskId !== problem.taskId)
    .map((t, i) => ({ ...t, key: `t${i + 1}` }));

  const user = buildEventProposalsUserMessage({
    today: input.today,
    members: input.members,
    milestone: input.milestone,
    card,
    templates,
    otherTasks: otherTasks.map((t) => ({
      key: t.key,
      title: t.title,
      ownerNames: t.assigneeIds.map(nameOf),
      deadline: t.deadline,
      progress: t.progress,
    })),
    availability: input.availability
      .filter((a) => !blocked.has(a.memberId) && nameById.has(a.memberId))
      .map((a) => {
        const mine = otherTasks.filter((t) => t.assigneeIds.includes(a.memberId));
        return {
          name: nameOf(a.memberId),
          openTasks: mine
            .filter((t) => t.progress < 100)
            .map((t) => ({ title: t.title, progress: t.progress })),
          doneTasks: [
            ...mine.filter((t) => t.progress >= 100).map((t) => ({ title: t.title, past: false })),
            ...(input.pastTasks ?? [])
              .filter((t) => t.assigneeIds.includes(a.memberId))
              .map((t) => ({ title: t.title, past: true })),
          ],
        };
      }),
    reportHistory: formatReportHistory(input.reportHistory ?? []),
    coordinationSummary: input.coordinationSummary?.trim() || null,
    chatLines: formatEventChat(input.chat ?? [], input.members),
    instruction: input.instruction ?? null,
    previous:
      input.previous?.map((p) => ({
        templateLabel: p.templateLabel,
        title: p.title,
        summary: p.summary,
      })) ?? null,
  });

  const ctx = {
    problem,
    otherTasks,
    templates,
    memberIds: new Set(input.members.map((m) => m.id)),
    today: input.today,
    newId: input.newId ?? (() => nanoid(10)),
  };
  const checkCtx = {
    problemTaskId: problem.taskId,
    originalOwnerIds: problem.assigneeIds,
    problemTitle: problem.title,
    problemDeadline: problem.deadline,
  };

  const problemsOf = (proposals: EventProposalContent[]) => {
    const problems = Object.fromEntries(
      proposals.map((p) => [
        p.id,
        templateProblems(
          templates.find((t) => t.id === p.template)!,
          p,
          checkCtx,
        ),
      ]),
    );
    const problemCount = Object.values(problems).reduce((n, list) => n + list.length, 0);
    return { problems, problemCount };
  };

  const situation = eventSituation(input.reason);
  const cacheKey = proposalsCacheKey({
    situation,
    problemTitle: problem.title,
    ownerNames: problem.assigneeIds.map(nameOf),
    memberNames: input.members.map((m) => m.name),
    instruction: input.instruction ?? null,
  });
  if (useCache) {
    const cached = readProposalsCache(cacheKey);
    if (cached) {
      const proposals = cleanEventProposals(
        remapCachedProposals(cached, {
          members: input.members,
          otherTasks: otherTasks.map((t) => ({ key: t.key, title: t.title })),
          today: input.today,
        }),
        ctx,
      );
      // 這次的任務和存快取時差太多（3 個方案湊不齊）就照常呼叫 LLM
      if (proposals.length === PROPOSAL_COUNT) {
        return {
          proposals,
          templateProblems: problemsOf(proposals).problems,
          llmRaw: { fromCache: true, key: cacheKey, promptVersion: cached.promptVersion },
          fromCache: true,
          cacheFile: null,
        };
      }
    }
  }

  const attempt = async () => {
    const response = await generateStructured({
      model: MODELS.sonnet,
      system: EVENT_PROPOSALS_SYSTEM,
      user,
      schema: LlmEventProposals,
      maxTokens: 8000,
      effort: "medium",
    });
    const proposals = cleanEventProposals(response.data, ctx);
    return { response, proposals, ...problemsOf(proposals) };
  };
  type Attempt = Awaited<ReturnType<typeof attempt>>;
  const better = (a: Attempt | null, b: Attempt) =>
    !a ||
    b.proposals.length > a.proposals.length ||
    (b.proposals.length === a.proposals.length && b.problemCount < a.problemCount)
      ? b
      : a;

  let best: Attempt | null = null;
  for (let i = 0; i < 2; i++) {
    let result: Attempt;
    try {
      result = await attempt();
    } catch (err) {
      if (err instanceof LlmError && err.reason === "PARSE_FAILED") continue;
      if (best) break; // 重試時網路／API 錯誤：用第一次的結果
      throw err;
    }
    best = better(best, result);
    if (best.proposals.length === PROPOSAL_COUNT && best.problemCount === 0) break;
  }
  if (!best || best.proposals.length < PROPOSAL_COUNT) {
    throw new LlmError("PARSE_FAILED", `整理後只有 ${best?.proposals.length ?? 0} 個有效方案`);
  }

  return {
    proposals: best.proposals,
    templateProblems: best.problems,
    llmRaw: {
      promptVersion: EVENT_PROPOSALS_PROMPT_VERSION,
      provider: best.response.provider,
      model: best.response.model,
      message: best.response.raw,
    },
    fromCache: false,
    cacheFile: {
      kind: "proposals",
      key: cacheKey,
      promptVersion: EVENT_PROPOSALS_PROMPT_VERSION,
      model: best.response.model,
      createdAt: new Date().toISOString(),
      today: input.today,
      members: input.members,
      otherTasks: otherTasks.map((t) => ({ key: t.key, title: t.title })),
      output: best.response.data,
    },
  };
}
