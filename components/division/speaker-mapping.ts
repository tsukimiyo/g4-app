import { nanoid } from "nanoid";
import { z } from "zod";

import { ApiErrorBody, ImportResult, SpeakerMappingInput } from "@/lib/schemas/api";

import { id, ymd } from "@/lib/schemas/common";

import { DraftTask, DraftWithWarnings } from "@/lib/schemas/division";

import type { ParsedTranscript } from "@/lib/schemas/transcript";

import { matchSpeakers } from "@/lib/transcript/match-speakers";

import type { ManualMember } from "./manual-draft";

// ======================================================
// 基本設定及資料型別
// ======================================================

export const IGNORE_SPEAKER = "ignore";

const SESSION_PREFIX = "g4-app:speaker-session:";

const DEMO_TASKS_PREFIX = "g4-app:demo:transcript-tasks:";

const SpeakerSessionSchema = z
  .object({
    pid: z.string().min(1),
    fileName: z.string().min(1),
    format: z.enum(["standard", "line"]),
    dropped: z.number().int().nonnegative(),
    importResult: ImportResult,
    meetingDate: z.string(),
    choices: z.array(z.string()),
    draftId: id.nullable(),
  })
  .refine(
    (session) =>
      session.importResult.messageCount > 0 &&
      session.importResult.speakers.length > 0 &&
      session.choices.length === session.importResult.speakers.length &&
      new Set(session.importResult.speakers.map((speaker) => speaker.speakerRaw)).size ===
        session.importResult.speakers.length,
    {
      message: "發言者對應資料不完整。",
    },
  );

export type SpeakerSession = z.infer<typeof SpeakerSessionSchema>;

export type SpeakerStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type SessionMetadata = {
  fileName: string;
  format: "standard" | "line";
  dropped: number;
};

// ======================================================
// 日期驗證
// ======================================================

export function isValidMeetingDate(value: string): boolean {
  if (!ymd.safeParse(value).success) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// ======================================================
// Mock 匯入結果
// 使用 D 的正式 matchSpeakers 函數
// ======================================================

export function createDemoImport(
  transcript: ParsedTranscript,
  members: ManualMember[],
  importId = crypto.randomUUID(),
): ImportResult {
  return ImportResult.parse({
    importId,
    messageCount: transcript.messages.length,
    meetingDate: transcript.meetingDate,
    speakers: matchSpeakers(transcript.speakers, members, new Map<string, string | null>()),
  });
}

// ======================================================
// 建立發言者對應資料
// ======================================================

export function createSpeakerSession(
  pid: string,
  metadata: SessionMetadata,
  importResult: ImportResult,
): SpeakerSession {
  const choices = importResult.speakers.map((speaker) => {
    // 已成功匹配組員。
    if (speaker.suggestedMemberId !== null) {
      return speaker.suggestedMemberId;
    }

    // 歷史紀錄已確認為非組員。
    if (speaker.matchedBy === "alias") {
      return IGNORE_SPEAKER;
    }

    // 尚未配對，等待使用者人工確認。
    return "";
  });

  return SpeakerSessionSchema.parse({
    pid,
    ...metadata,
    importResult,
    meetingDate: importResult.meetingDate ?? "",
    choices,
    draftId: null,
  });
}

// ======================================================
// 發言者對應暫存
// ======================================================

export function speakerSessionKey(pid: string): string {
  return `${SESSION_PREFIX}${pid}`;
}

export function writeSpeakerSession(
  session: SpeakerSession,
  storage: SpeakerStorage = sessionStorage,
): void {
  const validated = SpeakerSessionSchema.parse(session);

  storage.setItem(speakerSessionKey(validated.pid), JSON.stringify(validated));
}

export function readSpeakerSession(
  pid: string,
  importId?: string,
  storage: SpeakerStorage = sessionStorage,
): SpeakerSession {
  const raw = storage.getItem(speakerSessionKey(pid));

  if (raw === null) {
    throw new Error("找不到匯入資料，請返回匯入頁。");
  }

  let session: SpeakerSession;

  try {
    session = SpeakerSessionSchema.parse(JSON.parse(raw));
  } catch {
    throw new Error("匯入資料格式不正確，請重新匯入。");
  }

  if (session.pid !== pid) {
    throw new Error("匯入資料不屬於目前專題。");
  }

  if (importId !== undefined && session.importResult.importId !== importId) {
    throw new Error("匯入編號不一致，請返回匯入頁。");
  }

  return session;
}

export function clearSpeakerSession(pid: string, storage: SpeakerStorage = sessionStorage): void {
  storage.removeItem(speakerSessionKey(pid));
}

// ======================================================
// 驗證組員是否仍存在
// ======================================================

export function sanitizeSpeakerChoices(
  session: SpeakerSession,
  members: ManualMember[],
): SpeakerSession {
  const memberIds = new Set(members.map((member) => member.id));

  return {
    ...session,
    choices: session.choices.map((choice) => {
      if (choice === IGNORE_SPEAKER) {
        return choice;
      }

      return memberIds.has(choice) ? choice : "";
    }),
  };
}

// ======================================================
// 建立正式 API 所需的發言者對應資料
// ======================================================

export function buildSpeakerMapping(
  session: SpeakerSession,
  members: ManualMember[],
): SpeakerMappingInput {
  const validated = SpeakerSessionSchema.parse(session);

  if (!isValidMeetingDate(validated.meetingDate)) {
    throw new Error("請填寫有效的討論日期。");
  }

  const memberIds = new Set(members.map((member) => member.id));

  const mappings = validated.importResult.speakers.map((speaker, index) => {
    const choice = validated.choices[index];

    // 明確標記為非組員。
    if (choice === IGNORE_SPEAKER) {
      return {
        speakerRaw: speaker.speakerRaw,
        memberId: null,
      };
    }

    // 尚未人工確認。
    if (!choice) {
      throw new Error(`請確認「${speaker.speakerRaw}」對應的組員，或標記為非組員。`);
    }

    // 防止已退出專題的組員被送出。
    if (!memberIds.has(choice)) {
      throw new Error(`「${speaker.speakerRaw}」對應的組員不存在。`);
    }

    return {
      speakerRaw: speaker.speakerRaw,
      memberId: choice,
    };
  });

  return SpeakerMappingInput.parse({
    meetingDate: validated.meetingDate,
    mappings,
  });
}

// ======================================================
// Mock 逐字稿分工草稿
//
// 僅供前端流程測試。
// 不呼叫 AI、不分析逐字稿語意。
// ======================================================

export function buildMockTranscriptTasks(
  input: SpeakerMappingInput,
  newKey: () => string = nanoid,
): DraftTask[] {
  const validated = SpeakerMappingInput.parse(input);

  const tasks: DraftTask[] = [];

  for (const mapping of validated.mappings) {
    // 非組員不會成為任務負責人。
    if (mapping.memberId === null) {
      continue;
    }

    tasks.push({
      key: newKey(),
      taskId: null,

      title: `模擬任務 ${tasks.length + 1}：${mapping.speakerRaw}`.slice(0, 40),

      assignees: [
        {
          memberId: mapping.memberId,
          part: null,
        },
      ],

      deadline: null,
      deadlineText: null,
      evidence: [],
      confidence: null,
      reportEveryDays: null,
      reportTime: "21:00",
    });
  }

  // 刻意新增未指派任務，
  // 用來測試分工調整頁的警告功能。
  tasks.push({
    key: newKey(),
    taskId: null,
    title: "模擬任務：待指派",
    assignees: [],
    deadline: null,
    deadlineText: null,
    evidence: [],
    confidence: null,
    reportEveryDays: null,
    reportTime: "21:00",
  });

  return DraftTask.array().parse(tasks);
}

// ======================================================
// Mock 逐字稿草稿暫存
// 與 STEP 15 手動草稿分開儲存
// ======================================================

function demoTasksKey(importId: string): string {
  return `${DEMO_TASKS_PREFIX}${id.parse(importId)}`;
}

export function writeDemoTranscriptTasks(
  importId: string,
  tasks: DraftTask[],
  storage: SpeakerStorage = sessionStorage,
): void {
  const validated = DraftTask.array().min(1).parse(tasks);

  storage.setItem(demoTasksKey(importId), JSON.stringify(validated));
}

export function readDemoTranscriptTasks(
  importId: string,
  storage: SpeakerStorage = sessionStorage,
): DraftTask[] {
  const raw = storage.getItem(demoTasksKey(importId));

  if (raw === null) {
    throw new Error("找不到模擬分工草稿，請重新匯入。");
  }

  try {
    return DraftTask.array().min(1).parse(JSON.parse(raw));
  } catch {
    throw new Error("模擬分工草稿格式不正確。");
  }
}

// ======================================================
// 正式 API 共用請求函數
// ======================================================

async function requestJson(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch,
): Promise<unknown> {
  let response: Response;

  try {
    response = await fetcher(url, init);
  } catch {
    throw new Error("網路連線失敗，無法確認伺服器是否已完成操作。");
  }

  if (response.status === 501) {
    throw new Error("正式 API 尚未完成，請使用 Mock 模式測試。");
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new Error("伺服器回傳格式不正確。");
  }

  if (!response.ok) {
    const parsed = ApiErrorBody.safeParse(payload);

    if (response.status === 502 || (parsed.success && parsed.data.error.code === "LLM_FAILED")) {
      throw new Error("AI 抽取分工失敗，請稍後再試，或改用手動輸入分工。");
    }

    if (parsed.success) {
      throw new Error(parsed.data.error.message);
    }

    throw new Error(`操作失敗（HTTP ${response.status}）。`);
  }

  return payload;
}

// ======================================================
// 正式發言者對應及 AI 抽取 API
//
// 1. PUT  /api/imports/[iid]/speakers
// 2. POST /api/imports/[iid]/extract
//
// STEP 17 再進行正式端到端驗收。
// ======================================================

export async function submitSpeakerMapping(
  pid: string,
  importId: string,
  input: SpeakerMappingInput,
  fetcher: typeof fetch = fetch,
): Promise<DraftWithWarnings> {
  const validated = SpeakerMappingInput.parse(input);

  if (!isValidMeetingDate(validated.meetingDate)) {
    throw new Error("請填寫有效的討論日期。");
  }

  const basePath = `/api/imports/${encodeURIComponent(importId)}`;

  // 第一階段：儲存發言者對應。
  const mapped = await requestJson(
    `${basePath}/speakers`,
    {
      method: "PUT",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(validated),
    },
    fetcher,
  );

  const mappedResult = z
    .object({
      ok: z.literal(true),
    })
    .safeParse(mapped);

  if (!mappedResult.success) {
    throw new Error("發言者對應回傳格式不正確。");
  }

  // 第二階段：呼叫 AI 抽取分工。
  const payload = await requestJson(
    `${basePath}/extract`,
    {
      method: "POST",
    },
    fetcher,
  );

  const result = DraftWithWarnings.safeParse(payload);

  if (!result.success) {
    throw new Error("AI 分工草稿格式不正確。");
  }

  // 防止載入其他專題或匯入資料的草稿。
  if (
    result.data.draft.projectId !== pid ||
    result.data.draft.importId !== importId ||
    result.data.draft.source !== "txt"
  ) {
    throw new Error("分工草稿與目前匯入資料不一致。");
  }

  return result.data;
}
