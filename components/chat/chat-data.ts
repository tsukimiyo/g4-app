// 聊天室的讀寫：讀走 Supabase（RLS：私人聊天室只有成員讀得到），寫走 C 的 API。owner：B
import { patchJson, postJson } from "@/lib/api-client";
import { MOCK_MODE, mockMembers } from "@/lib/mock-mode";
import milestonesMock from "@/mocks/milestones.json";
import {
  mockAddMembers,
  mockChannels,
  mockClosedEvents,
  mockMe,
  mockMessages,
  mockSendFile,
} from "@/lib/mock-week2";
import { id as idSchema } from "@/lib/schemas/common";
import { browserUserId } from "@/lib/auth/browser-user";
import { createClient } from "@/lib/supabase/client";
import { eventChannelName } from "@/components/events/event-model";
import { eventDeadline, isAiNotice } from "@/lib/rules/event-rules";
import {
  PAGE_SIZE,
  sortChannels,
  unreadFilter,
  type ChatChannel,
  type ChatMessage,
} from "./chat-model";

export type ChatMember = { id: string; displayName: string; color: string };
export type ChatPeople = { me: ChatMember; members: ChatMember[] };

const LOAD_FAILED = "讀取聊天室失敗，請重新整理";

function assertId(...values: string[]) {
  if (values.some((v) => !idSchema.safeParse(v).success)) throw new Error("找不到這個聊天室");
}

export async function loadPeople(pid: string): Promise<ChatPeople> {
  if (MOCK_MODE) return { me: mockMe, members: mockMembers };
  assertId(pid);
  const db = createClient();
  const userId = await browserUserId();
  if (!userId) throw new Error("請先登入");
  const { data, error } = await db
    .from("members")
    .select("id, display_name, color, user_id")
    .eq("project_id", pid)
    .order("joined_at");
  if (error) throw new Error(LOAD_FAILED);
  const members = data.map((m) => ({ id: m.id, displayName: m.display_name, color: m.color }));
  const meRow = data.find((m) => m.user_id === userId);
  const me = members.find((m) => m.id === meRow?.id);
  if (!me) throw new Error("你不是這個專題的組員");
  return { me, members };
}

/** 聊天列表用的最新一則訊息；fromMe 時前端顯示「你」 */
export type ChannelPreview = { sender: string; fromMe: boolean; text: string };
/** archived：協調完的事件聊天室（12/19：列表放在「封存」底下，唯讀） */
export type ChannelRow = ChatChannel & {
  unread: number;
  latest: ChannelPreview | null;
  archived: boolean;
};

function preview(
  m: Pick<ChatMessage, "senderId" | "content" | "file"> | undefined,
  people: ChatPeople,
): ChannelPreview | null {
  if (!m) return null;
  if (isAiNotice(m.content)) return { sender: "AI", fromMe: false, text: m.content.slice(1, -1) };
  return {
    sender: people.members.find((p) => p.id === m.senderId)?.displayName ?? "已退出的組員",
    fromMe: m.senderId === people.me.id,
    text: m.file ? `傳送了檔案：${m.file.name}` : m.content,
  };
}

export async function loadChannels(pid: string): Promise<ChannelRow[]> {
  if (MOCK_MODE) {
    const people = { me: mockMe, members: mockMembers };
    return sortChannels(
      mockChannels.map((c) => ({ ...c, activityAt: (mockMessages[c.id] ?? []).at(-1)?.createdAt })),
    ).map(({ activityAt: _activityAt, ...c }) => ({
      ...c,
      archived: !!c.event && mockClosedEvents.has(c.event.id),
      latest: preview((mockMessages[c.id] ?? []).at(-1), people),
      unread: isMuted(c.id)
        ? 0
        : (mockMessages[c.id] ?? []).filter(
            (m) => m.senderId !== mockMe.id && Date.parse(m.createdAt) > Date.parse(lastRead(c.id)),
          ).length,
    }));
  }
  const db = createClient();
  // 每間聊天室的最新一則一起讀，不用一間一間問
  const [people, { data, error }] = await Promise.all([
    loadPeople(pid),
    db
      .from("channels")
      .select(
        "id, name, is_private, is_default, event_id, created_at, messages!messages_channel_fkey(sender_id, content, created_at)",
      )
      .eq("project_id", pid)
      .order("created_at")
      .order("created_at", { referencedTable: "messages", ascending: false })
      .limit(1, { referencedTable: "messages" }),
  ]);
  if (error) throw new Error(LOAD_FAILED);
  const { me } = people;
  const events = await loadChannelEvents(data.flatMap((c) => (c.event_id ? [c.event_id] : [])));
  const nameOf = (c: (typeof data)[number]) => {
    const event = c.event_id ? events.get(c.event_id) : undefined;
    return event ? eventChannelName(event.type, event.taskTitle) : c.name;
  };
  const channels = data.map((c) => ({
    id: c.id,
    name: nameOf(c),
    isPrivate: c.is_private,
    isDefault: c.is_default,
    createdAt: c.created_at,
    last: c.messages[0],
    archived: !!c.event_id && !!events.get(c.event_id)?.closed,
  }));
  const rows = await Promise.all(
    channels.map(async ({ createdAt, last, ...channel }) => {
      // 最新一則都讀過了（或靜音）就沒有未讀，不用再問資料庫
      const since = lastRead(channel.id);
      const mayHaveUnread =
        !!last && !isMuted(channel.id) && Date.parse(last.created_at) > Date.parse(since);
      const unread = mayHaveUnread
        ? await db
            .from("messages")
            .select("id", { count: "exact", head: true })
            .eq("channel_id", channel.id)
            .neq("sender_id", me.id)
            .gt("created_at", since)
        : { count: 0 };
      const latest = preview(
        last ? { senderId: last.sender_id, content: last.content } : undefined,
        people,
      );
      return {
        ...channel,
        unread: unread.count ?? 0,
        latest,
        activityAt: last?.created_at ?? createdAt,
      };
    }),
  );
  return sortChannels(rows).map(({ activityAt: _activityAt, ...row }) => row);
}

// 組員的 id 不會變，記在記憶體裡，導覽列每次算未讀不用再查
const myMemberIds = new Map<string, string>();

async function myMemberId(pid: string): Promise<string | null> {
  const userId = await browserUserId();
  if (!userId) return null;
  const key = `${pid}:${userId}`;
  const known = myMemberIds.get(key);
  if (known) return known;
  const { data } = await createClient()
    .from("members")
    .select("id")
    .eq("project_id", pid)
    .eq("user_id", userId)
    .maybeSingle();
  if (data) myMemberIds.set(key, data.id);
  return data?.id ?? null;
}

/**
 * 導覽列用：所有聊天室的未讀總數；讀不到時當成 0。只要兩、三個查詢，不用載入整個聊天室列表。
 * 12/19：新建、還沒點開過的聊天室（還沒有別人的訊息）也算一則，聊天的圖示才會跳紅點。
 */
export async function countUnreadMessages(pid: string): Promise<number> {
  try {
    if (MOCK_MODE) return (await loadChannels(pid)).reduce((sum, c) => sum + c.unread, 0);
    assertId(pid);
    const db = createClient();
    const [me, channels] = await Promise.all([
      myMemberId(pid),
      db.from("channels").select("id, created_at").eq("project_id", pid),
    ]);
    const open = (channels.data ?? []).filter((c) => !isMuted(c.id));
    if (!me || open.length === 0) return 0;
    const fresh = open.filter((c) => isNewRoom(pid, c.id, c.created_at)).map((c) => c.id);
    const [{ count }, withMessages] = await Promise.all([
      db
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("project_id", pid)
        .neq("sender_id", me)
        .or(unreadFilter(open.map((c) => ({ id: c.id, since: lastRead(c.id) })))),
      fresh.length
        ? db.from("messages").select("channel_id").in("channel_id", fresh).neq("sender_id", me)
        : Promise.resolve({ data: [] as { channel_id: string }[] }),
    ]);
    // 新聊天室裡已經有別人的訊息：上面的未讀數已經算到了，不重複算
    const counted = new Set((withMessages.data ?? []).map((m) => m.channel_id));
    return (count ?? 0) + fresh.filter((cid) => !counted.has(cid)).length;
  } catch {
    return 0;
  }
}

/**
 * 個人頁「前往協調聊天室」的紅點：這間聊天室有別人的新訊息，或是新建之後還沒點開過。讀不到時當成沒有。
 */
export async function hasChannelNews(pid: string, cid: string): Promise<boolean> {
  try {
    if (MOCK_MODE || isMuted(cid)) return false;
    assertId(pid, cid);
    const db = createClient();
    const [me, channel] = await Promise.all([
      myMemberId(pid),
      db.from("channels").select("created_at").eq("project_id", pid).eq("id", cid).maybeSingle(),
    ]);
    if (!me || !channel.data) return false;
    if (isNewRoom(pid, cid, channel.data.created_at)) return true;
    const { count } = await db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("channel_id", cid)
      .neq("sender_id", me)
      .gt("created_at", lastRead(cid));
    return (count ?? 0) > 0;
  } catch {
    return false;
  }
}

/** milestoneId：這間是哪個 Milestone 的「討論分工」聊天室（D，spec-changes #35）；一般聊天室為 null */
/** 事件聊天室（Week 3）的事件內容；closed = 已解決或已寄信（聊天室照樣可以聊，公告改成已結束） */
export type ChannelEvent = {
  id: string;
  closed: boolean;
  type: "help" | "coordination";
  taskTitle: string | null;
  reason: string;
  severity: "orange" | "red";
  /** 倒數截止（橘色到轉紅、紅色到寄信）；已結束 = null */
  expiresAt: string | null;
};

export type RoomChannel = ChatChannel & {
  milestoneId: string | null;
  /** 開了 AI 讀取才能整理成分工（C 的 imports/chat 會檢查） */
  allowAi: boolean;
  event: ChannelEvent | null;
};

export type MilestoneOption = { id: string; name: string; startDate: string; endDate: string };

/** 整理成分工要套用到哪個 Milestone：新的在前 */
export async function loadMilestoneOptions(pid: string): Promise<MilestoneOption[]> {
  if (MOCK_MODE) {
    return milestonesMock.milestones
      .map(({ id, name, startDate, endDate }) => ({ id, name, startDate, endDate }))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }
  const { data, error } = await createClient()
    .from("milestones")
    .select("id, name, start_date, end_date")
    .eq("project_id", pid)
    .order("start_date", { ascending: false });
  if (error) throw new Error("讀不到 Milestone，請稍後再試");
  return data.map((m) => ({
    id: m.id,
    name: m.name,
    startDate: m.start_date,
    endDate: m.end_date,
  }));
}

export async function loadChannel(pid: string, cid: string): Promise<RoomChannel> {
  if (MOCK_MODE) {
    const channel = mockChannels.find((c) => c.id === cid);
    if (!channel) throw new Error("找不到這個聊天室");
    return {
      id: channel.id,
      name: channel.name,
      isPrivate: channel.isPrivate,
      isDefault: channel.isDefault,
      milestoneId: null,
      allowAi: channel.allowAi,
      event: channel.event
        ? { ...channel.event, closed: mockClosedEvents.has(channel.event.id) }
        : null,
    };
  }
  assertId(pid, cid);
  const { data, error } = await createClient()
    .from("channels")
    .select("id, name, is_private, is_default, milestone_id, event_id, allow_ai")
    .eq("project_id", pid)
    .eq("id", cid)
    .maybeSingle();
  if (error) throw new Error(LOAD_FAILED);
  if (!data) throw new Error("找不到這個聊天室，或你不在裡面");
  const event = data.event_id
    ? (await loadChannelEvents([data.event_id])).get(data.event_id)
    : null;
  return {
    id: data.id,
    name: event ? eventChannelName(event.type, event.taskTitle) : data.name,
    isPrivate: data.is_private,
    isDefault: data.is_default,
    milestoneId: data.milestone_id,
    allowAi: data.allow_ai,
    event: event ?? null,
  };
}

const ms = (v: string | null) => (v === null ? null : Date.parse(v));

/** 事件聊天室用：事件內容與任務名稱（RLS：組員讀得到） */
async function loadChannelEvents(eventIds: string[]): Promise<Map<string, ChannelEvent>> {
  const result = new Map<string, ChannelEvent>();
  if (eventIds.length === 0) return result;
  const db = createClient();
  const { data: events } = await db
    .from("events")
    .select(
      "id, type, reason, severity, task_id, started_at, red_at, resolved_at, emailed_at, tasks!events_task_fkey(title)",
    )
    .in("id", eventIds);
  if (!events?.length) return result;
  for (const e of events) {
    const deadline = eventDeadline({
      startedAt: Date.parse(e.started_at),
      redAt: ms(e.red_at),
      resolvedAt: ms(e.resolved_at),
      emailedAt: ms(e.emailed_at),
    });
    result.set(e.id, {
      id: e.id,
      closed: e.resolved_at !== null || e.emailed_at !== null,
      type: e.type === "help" ? "help" : "coordination",
      taskTitle: e.tasks?.title ?? null,
      reason: e.reason,
      severity: e.severity === "red" ? "red" : "orange",
      expiresAt: deadline === null ? null : new Date(deadline).toISOString(),
    });
  }
  return result;
}

export type ChannelDetail = ChatChannel & {
  allowAi: boolean;
  members: ChatMember[];
  /** 還不在這個聊天室的組員；公開聊天室一定是空的 */
  outsiders: ChatMember[];
};

export async function loadChannelDetail(pid: string, cid: string): Promise<ChannelDetail> {
  const [channel, { members }] = await Promise.all([loadChannel(pid, cid), loadPeople(pid)]);
  let allowAi: boolean;
  let memberIds: string[];
  if (MOCK_MODE) {
    const mock = mockChannels.find((c) => c.id === cid);
    allowAi = mock?.allowAi ?? false;
    memberIds = mock?.memberIds ?? [];
  } else {
    const db = createClient();
    const [info, joined] = await Promise.all([
      db.from("channels").select("allow_ai").eq("id", cid).single(),
      db.from("channel_members").select("member_id").eq("channel_id", cid),
    ]);
    if (info.error || joined.error) throw new Error(LOAD_FAILED);
    allowAi = info.data.allow_ai;
    memberIds = joined.data.map((m) => m.member_id);
  }
  // 公開聊天室包含全組
  const inside = channel.isPrivate ? members.filter((m) => memberIds.includes(m.id)) : members;
  const outsiders = members.filter((m) => !inside.includes(m));
  return { ...channel, allowAi, members: inside, outsiders };
}

/** 最新一頁；給 before 就是比它更早的一頁（含同一時間的，由 mergeMessages 去重複） */
export async function loadMessages(cid: string, before?: string): Promise<ChatMessage[]> {
  if (MOCK_MODE) return before ? [] : (mockMessages[cid] ?? []);
  assertId(cid);
  let query = createClient()
    .from("messages")
    .select("id, sender_id, content, created_at")
    .eq("channel_id", cid);
  if (before) query = query.lte("created_at", before);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE);
  if (error) throw new Error("讀取訊息失敗，請重新整理");
  return data.map((m) => ({
    id: m.id,
    senderId: m.sender_id,
    content: m.content,
    createdAt: m.created_at,
  }));
}

const channelsUrl = (pid: string) => `/api/projects/${encodeURIComponent(pid)}/channels`;

export const createChannel = (
  pid: string,
  input: { name: string; isPrivate: boolean; memberIds: string[]; allowAi: boolean },
) => postJson<{ channel: ChatChannel }>(channelsUrl(pid), input).then((r) => r.channel);

export const sendMessage = (pid: string, cid: string, content: string) =>
  postJson<{ message: ChatMessage }>(`${channelsUrl(pid)}/${encodeURIComponent(cid)}/messages`, {
    content,
  }).then((r) => r.message);

/** 新增成員要等 C 的 API；在那之前只有 Mock 模式看得到 */
export const ADD_MEMBERS_READY = MOCK_MODE;

/** 開關 AI 讀取聊天紀錄（聊天室成員都可以改；會用自己的名義在聊天室留一句話） */
export async function setChannelAllowAi(pid: string, cid: string, allowAi: boolean): Promise<void> {
  if (MOCK_MODE) {
    const mock = mockChannels.find((c) => c.id === cid);
    if (mock) mock.allowAi = allowAi;
    return;
  }
  await patchJson(`/api/projects/${encodeURIComponent(pid)}/channels/${encodeURIComponent(cid)}`, {
    allowAi,
  });
}

export async function addChannelMembers(cid: string, memberIds: string[]): Promise<void> {
  if (!ADD_MEMBERS_READY) throw new Error("新增成員還沒開放");
  mockAddMembers(cid, memberIds);
}

/** 傳檔案要等 C 的儲存空間與 API；在那之前只有 Mock 模式看得到按鈕 */
export const FILES_READY = MOCK_MODE;
export const MAX_FILE_MB = 10;

export async function sendFile(cid: string, file: File): Promise<ChatMessage> {
  if (!FILES_READY) throw new Error("傳送檔案還沒開放");
  return mockSendFile(cid, file);
}

// 資料庫沒有「讀到哪裡」的欄位，所以未讀數只記在這台裝置的瀏覽器
const readKey = (cid: string) => `g4-app:chat:last-read:${cid}`;
const NEVER = "1970-01-01T00:00:00Z";

function lastRead(cid: string): string {
  try {
    return localStorage.getItem(readKey(cid)) ?? NEVER;
  } catch {
    return NEVER; // 瀏覽器封鎖儲存空間
  }
}

export function rememberRead(cid: string, createdAt: string) {
  try {
    localStorage.setItem(readKey(cid), createdAt);
  } catch {
    // 存不了就只是未讀數不準，不影響聊天
  }
}

// 新聊天室：這台裝置從來沒點開過、也沒讀過訊息的聊天室。只算這台裝置第一次算紅點之後才建立的，
// 免得剛更新時，以前就有、但從沒點開的聊天室全部變成「新的」
const openedKey = (cid: string) => `g4-app:chat:opened:${cid}`;
const newSinceKey = (pid: string) => `g4-app:chat:new-since:${pid}`;

export function rememberOpened(cid: string) {
  try {
    localStorage.setItem(openedKey(cid), "1");
  } catch {
    // 存不了就只是紅點不準
  }
}

function isNewRoom(pid: string, cid: string, createdAt: string): boolean {
  try {
    if (localStorage.getItem(openedKey(cid)) || localStorage.getItem(readKey(cid))) return false;
    let since = localStorage.getItem(newSinceKey(pid));
    if (!since) {
      since = new Date().toISOString();
      localStorage.setItem(newSinceKey(pid), since);
    }
    return Date.parse(createdAt) > Date.parse(since);
  } catch {
    return false;
  }
}

// 靜音也只記在這台裝置：不算未讀、不出現紅點
const muteKey = (cid: string) => `g4-app:chat:muted:${cid}`;

export function isMuted(cid: string): boolean {
  try {
    return localStorage.getItem(muteKey(cid)) === "1";
  } catch {
    return false;
  }
}

export function setMuted(cid: string, muted: boolean) {
  try {
    if (muted) localStorage.setItem(muteKey(cid), "1");
    else localStorage.removeItem(muteKey(cid));
  } catch {
    // 存不了就維持原本的設定
  }
}
