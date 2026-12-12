// Mock 模式的 Week 2 假資料：通知、聊天室、跨專題任務。存在瀏覽器記憶體，重新整理就還原（個人資料存 cookie）。owner：B
import type { ChatChannel, ChatMessage } from "@/components/chat/chat-model";
import { MOCK_PROJECT_ID, mockMembers } from "@/lib/mock-mode";
import type { MyTask } from "@/lib/schemas/week2-chat";
import type { Notification } from "@/lib/schemas/week2-notifications";
import { todayInTaipei } from "@/lib/time";
import milestonesMock from "@/mocks/milestones.json";

/** Mock 模式的「我」：和 A 的個人頁預設身分一樣（育誠） */
export const mockMe = mockMembers[3]!;

/** 個人資料頁存的名字和顏色（lib/mock-profile.ts 讀） */
export const MOCK_PROFILE_COOKIE = "g4-mock-profile";

const [pinyu, , shihan] = mockMembers;
const at = (hm: string) => `2026-12-03T${hm}:00+08:00`;
const milestoneId = milestonesMock.milestones[0]!.id;

export const mockNotifications: Notification[] = [
  {
    id: "0f5a1d3e-6f0b-4c39-9b50-3a5f2a1c0001",
    projectId: MOCK_PROJECT_ID,
    kind: "division_activated",
    title: "Revised Prototype 分工已更新",
    body: "品妤 送出了新的分工",
    link: `/p/${MOCK_PROJECT_ID}/milestones/${milestoneId}`,
    createdAt: at("15:20"),
    readAt: null,
  },
  {
    id: "0f5a1d3e-6f0b-4c39-9b50-3a5f2a1c0002",
    projectId: MOCK_PROJECT_ID,
    kind: "report_due",
    title: "該回報了：撰寫說明文字",
    body: null,
    link: `/p/${MOCK_PROJECT_ID}/personal`,
    createdAt: at("12:00"),
    readAt: null,
  },
  {
    id: "0f5a1d3e-6f0b-4c39-9b50-3a5f2a1c0003",
    projectId: MOCK_PROJECT_ID,
    kind: "review_assigned",
    title: "請檢查一份回報",
    body: "檢查是匿名的",
    link: `/p/${MOCK_PROJECT_ID}/review`,
    createdAt: at("09:30"),
    readAt: at("10:00"),
  },
];

/** 事件聊天室帶著事件內容（形狀同 components/chat/chat-data.ts 的 ChannelEvent，closed 另外記） */
export type MockChannelEvent = {
  id: string;
  type: "help" | "coordination";
  taskTitle: string | null;
  reason: string;
  severity: "orange" | "red";
  expiresAt: string | null;
};
type MockChannel = ChatChannel & {
  allowAi: boolean;
  memberIds: string[];
  event?: MockChannelEvent;
};

export const mockChannels: MockChannel[] = [
  {
    id: "mock-all",
    name: "全組",
    isPrivate: false,
    isDefault: true,
    allowAi: false,
    memberIds: [],
  },
  {
    id: "mock-private",
    name: "說明文字與影片",
    isPrivate: true,
    isDefault: false,
    allowAi: false,
    memberIds: [mockMe.id, shihan!.id],
  },
];

/** 假資料自己變動時在 window 上發出，useLiveRefresh 收到就更新（代替 Realtime） */
export const MOCK_CHANGED_EVENT = "g4-app:mock-changed";

export const mockMessages: Record<string, ChatMessage[]> = {
  "mock-all": [
    {
      id: "m1",
      senderId: pinyu!.id,
      content: "教授的 feedback 整理好了，放在雲端。",
      createdAt: at("08:12"),
    },
    { id: "m2", senderId: shihan!.id, content: "收到，我今晚改畫面。", createdAt: at("08:15") },
    {
      id: "m3",
      senderId: mockMe.id,
      content: "說明文字初稿也傳上來了",
      createdAt: at("08:20"),
    },
  ],
  // 時間是頁面載入的當下：每次重新整理都有一則未讀，方便測紅點
  "mock-private": [
    {
      id: "m4",
      senderId: shihan!.id,
      content: "影片的字幕我放好了，幫我看一下。",
      createdAt: new Date().toISOString(),
    },
  ],
};

export function mockCreateChannel(input: {
  name: string;
  isPrivate: boolean;
  allowAi: boolean;
  memberIds: string[];
}) {
  const channel: MockChannel = {
    id: `mock-${Date.now()}`,
    name: input.name,
    isPrivate: input.isPrivate,
    isDefault: false,
    allowAi: input.allowAi,
    memberIds: [mockMe.id, ...input.memberIds],
  };
  mockChannels.push(channel);
  mockMessages[channel.id] = [];
  return { channel };
}

/** 已結束（解決或寄信）的 Mock 事件；事件聊天室據此變成只能看 */
export const mockClosedEvents = new Set<string>();

/** 我來協調：照 C 的 week3_event_channel 開一個全組的「協調事件」聊天室，同一事件只開一次 */
export function mockEventChannel(event: MockChannelEvent): string {
  const old = mockChannels.find((c) => c.event?.id === event.id);
  if (old) {
    old.event = event;
    return old.id;
  }
  const kind = event.type === "help" ? "求助" : "需要協調";
  const channel: MockChannel = {
    id: `mock-event-${Date.now()}`,
    name: event.taskTitle ? `${kind}：${event.taskTitle}` : kind,
    isPrivate: false,
    isDefault: false,
    allowAi: true,
    memberIds: [],
    event,
  };
  mockChannels.push(channel);
  mockMessages[channel.id] = [];
  return channel.id;
}

export function mockAddMembers(channelId: string, memberIds: string[]) {
  const channel = mockChannels.find((c) => c.id === channelId);
  if (channel) channel.memberIds = [...new Set([...channel.memberIds, ...memberIds])];
}

function addMessage(channelId: string, message: Omit<ChatMessage, "id" | "createdAt">) {
  const added: ChatMessage = {
    ...message,
    id: `mock-${crypto.randomUUID()}`,
    createdAt: new Date().toISOString(),
  };
  mockMessages[channelId] = [...(mockMessages[channelId] ?? []), added];
  return added;
}

/** 我傳訊息 3 秒後，詩涵會在「另一個」聊天室傳一則，回到列表就看得到紅點 */
function replyElsewhere(channelId: string) {
  setTimeout(() => {
    addMessage(channelId === "mock-all" ? "mock-private" : "mock-all", {
      senderId: shihan!.id,
      content: "我這邊也更新了，有空看一下。",
    });
    window.dispatchEvent(new Event(MOCK_CHANGED_EVENT));
  }, 3000);
}

export function mockSendMessage(channelId: string, content: string) {
  replyElsewhere(channelId);
  return { message: addMessage(channelId, { senderId: mockMe.id, content }) };
}

/** 檔案只留在這個分頁的記憶體，不會上傳 */
export function mockSendFile(channelId: string, file: File): ChatMessage {
  return addMessage(channelId, {
    senderId: mockMe.id,
    content: file.name,
    file: { name: file.name, url: URL.createObjectURL(file) },
  });
}

/** 今天起第 n 天，讓緊急程度的外框每天都看得到 */
const inDays = (n: number) => todayInTaipei(new Date(Date.now() + n * 86_400_000));

const task = (n: number, over: Partial<MyTask>): MyTask => ({
  id: `0f5a1d3e-6f0b-4c39-9b50-3a5f2a1c01${String(n).padStart(2, "0")}`,
  projectId: MOCK_PROJECT_ID,
  projectTitle: "期末專題（mock）",
  course: "多媒體",
  milestoneId,
  milestoneName: "Revised Prototype",
  draftId: "0f5a1d3e-6f0b-4c39-9b50-3a5f2a1c0200",
  title: "撰寫說明文字",
  deadline: inDays(1),
  progress: 50,
  reportEveryDays: 3,
  reportTime: "21:00",
  createdAt: at("08:00"),
  part: null,
  ...over,
});

export const mockMyTasks: MyTask[] = [
  task(1, {}),
  task(2, {
    projectId: "demo-nlp",
    projectTitle: "自然語言處理報告",
    title: "整理資料集",
    deadline: inDays(12),
  }),
  task(3, { title: "整理會議紀錄", deadline: inDays(-2), progress: 100 }),
  task(4, { title: "剪接 demo 影片", deadline: inDays(3) }),
  task(5, { title: "更新流程圖", deadline: inDays(-1) }),
];

/** 專題一覽：多放幾個才看得出卡片顏色；點進去都是 demo */
export const mockOtherProjects = [
  {
    id: "demo-nlp",
    title: "自然語言處理報告",
    finalDeadline: "2026-12-30",
  },
  { id: "demo-db", title: "資料庫系統專題", finalDeadline: "2027-01-06" },
  { id: "demo-stat", title: "問卷分析", finalDeadline: "2026-12-18" },
];
