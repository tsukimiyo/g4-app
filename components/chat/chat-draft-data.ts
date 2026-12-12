// 聊天室「整理成分工草稿」讀資料（只讀；寫入都走 A 的 week2-milestone-api 與 D 的 /api）。owner：E
import { z } from "zod";
import { loadMilestones } from "@/components/milestone/milestone-data";
import { DraftTask } from "@/lib/schemas/division";
import { createClient } from "@/lib/supabase/client";
import {
  channelDraftHistory,
  pickerMilestones,
  type ActiveTask,
  type ChannelImport,
  type OpenDraft,
  type PickerMilestone,
} from "./chat-draft-model";

export type DraftMember = { id: string; displayName: string; color: string };

/** 專題資料：Milestone、組員、生效中的任務（讀一次要 8 個查詢，只在打開聊天室、分工提交時讀） */
type ProjectPart = {
  allowAi: boolean;
  milestones: PickerMilestone[];
  members: DraftMember[];
  /** milestoneId → 生效中的任務 */
  activeByMilestone: Map<string, ActiveTask[]>;
  /** 目前登入者的 member id */
  meId: string | null;
};

/** 這間聊天室的整理紀錄（3 個查詢，AI 整理時讀） */
type HistoryPart = {
  /** 這間聊天室整理過、還在草稿裡沒送出的 */
  pending: (ChannelImport & { tasks: DraftTask[] }) | null;
  /** 這間聊天室最近一次整理後送出的 */
  submitted: ChannelImport | null;
  /** 其他組員（或自己的另一個分頁）正在用 AI 整理這間聊天室 */
  integrating: { milestoneId: string; memberId: string } | null;
};

export type ChatDraftState = ProjectPart & HistoryPart;

/** 整理中斷（例如關掉分頁）時狀態會停在 extracting，超過這個時間就不算 */
export const INTEGRATING_MAX_MS = 150_000;

const HISTORY_LIMIT = 50;
const READ_FAILED = "無法讀取聊天室的分工草稿。";

async function loadProject(pid: string, cid: string, today: string): Promise<ProjectPart> {
  const [channel, data] = await Promise.all([
    createClient().from("channels").select("allow_ai").eq("id", cid).eq("project_id", pid).single(),
    loadMilestones(pid),
  ]);
  if (channel.error) throw new Error(READ_FAILED);
  const activeByMilestone = new Map<string, ActiveTask[]>();
  for (const t of data.tasks) {
    const list = activeByMilestone.get(t.milestoneId) ?? [];
    list.push({
      id: t.id,
      title: t.title,
      deadline: t.deadline,
      progress: t.progress,
      assigneeIds: t.assigneeIds,
    });
    activeByMilestone.set(t.milestoneId, list);
  }
  return {
    allowAi: channel.data.allow_ai,
    milestones: pickerMilestones(data.milestones, today),
    members: data.members,
    activeByMilestone,
    meId: data.meId ?? null,
  };
}

const parseTasks = (value: unknown) => z.array(DraftTask).catch([]).parse(value);

export async function loadChatDraftHistory(cid: string): Promise<HistoryPart> {
  const db = createClient();
  const [imports, running] = await Promise.all([
    db
      .from("transcript_imports")
      .select("id, milestone_id, messages_until")
      .eq("channel_id", cid)
      .eq("status", "done")
      .not("messages_until", "is", null)
      .not("milestone_id", "is", null)
      .order("messages_until", { ascending: false })
      .limit(HISTORY_LIMIT),
    db
      .from("transcript_imports")
      .select("milestone_id, created_by")
      .eq("channel_id", cid)
      .eq("status", "extracting")
      .gt("created_at", new Date(Date.now() - INTEGRATING_MAX_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (imports.error || running.error) throw new Error(READ_FAILED);

  const rows: ChannelImport[] = (imports.data ?? []).flatMap((r) =>
    r.milestone_id && r.messages_until
      ? [{ id: r.id, milestoneId: r.milestone_id, until: r.messages_until }]
      : [],
  );
  const drafts = rows.length
    ? await db
        .from("division_drafts")
        .select("import_id, status, tasks")
        .in(
          "import_id",
          rows.map((r) => r.id),
        )
    : null;
  if (drafts?.error) throw new Error(READ_FAILED);
  const draftRows = (drafts?.data ?? []).flatMap((d) =>
    d.import_id ? [{ importId: d.import_id, status: d.status, tasks: d.tasks }] : [],
  );
  const { pending, submitted } = channelDraftHistory(rows, draftRows);
  const open = draftRows.find((d) => d.importId === pending?.id && d.status === "draft");
  return {
    pending: pending ? { ...pending, tasks: parseTasks(open?.tasks) } : null,
    submitted,
    integrating: running.data?.milestone_id
      ? { milestoneId: running.data.milestone_id, memberId: running.data.created_by }
      : null,
  };
}

export async function loadChatDraftState(
  pid: string,
  cid: string,
  today: string,
): Promise<ChatDraftState> {
  const [project, history] = await Promise.all([
    loadProject(pid, cid, today),
    loadChatDraftHistory(cid),
  ]);
  return { ...project, ...history };
}

/** 這個 Milestone 開著的草稿是哪份匯入、有哪些任務（1 個查詢，有人存檔時讀）；沒有 = null */
export async function loadOpenDraftTasks(mid: string): Promise<OpenDraft | null> {
  const { data, error } = await createClient()
    .from("division_drafts")
    .select("import_id, tasks")
    .eq("milestone_id", mid)
    .eq("status", "draft")
    .maybeSingle();
  if (error) throw new Error(READ_FAILED);
  return data ? { importId: data.import_id, tasks: parseTasks(data.tasks) } : null;
}

/** 草稿依據（逐字稿訊息）；跟 A 的分工頁讀法一樣 */
export async function loadEvidence(
  importId: string,
  indexes: readonly number[],
): Promise<Map<number, { speakerRaw: string; time: string | null; text: string }>> {
  const db = createClient();
  const map = new Map<number, { speakerRaw: string; time: string | null; text: string }>();
  const unique = [...new Set(indexes)];
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await db
      .from("transcript_messages")
      .select("idx,speaker_raw,time,text")
      .eq("import_id", importId)
      .in("idx", unique.slice(i, i + 100));
    if (error) throw new Error("部分依據無法讀取。");
    for (const row of data)
      map.set(row.idx, { speakerRaw: row.speaker_raw, time: row.time, text: row.text });
  }
  return map;
}

/**
 * 這個分頁上次看到的草稿，以及組員（自己或別人）改過哪些欄位。存在 sessionStorage：
 * 收起或重新整理後再打開，比對就知道這段時間別人改了什麼。
 */
const SeenDraft = z.object({
  importId: z.string().nullable(),
  tasks: z.array(DraftTask),
  edited: z.record(z.string(), z.array(z.enum(["title", "assignees", "deadline"]))),
});
export type SeenDraft = z.infer<typeof SeenDraft>;
const seenKey = (draftId: string) => `g4-app:chat-draft-seen:${draftId}`;

export function readSeenDraft(draftId: string): SeenDraft | null {
  try {
    const raw = sessionStorage.getItem(seenKey(draftId));
    return raw ? SeenDraft.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** seen = null：草稿提交了，不用再記 */
export function writeSeenDraft(draftId: string, seen: SeenDraft | null): void {
  try {
    if (seen) sessionStorage.setItem(seenKey(draftId), JSON.stringify(seen));
    else sessionStorage.removeItem(seenKey(draftId));
  } catch {
    // 無痕模式等存不了：下次打開改用 initialEdits 推測，不影響編輯
  }
}
