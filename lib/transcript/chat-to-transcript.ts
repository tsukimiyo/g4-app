// owner: D | 聊天室訊息 → 逐字稿（spec-changes #35「現在討論」「聊天室匯入」）
// 純函式；測試：tests/unit/chat-to-transcript.test.ts
import type { TranscriptMessage } from "@/lib/schemas/transcript";
import { TIME_ZONE } from "@/lib/time";
import { MAX_MESSAGES } from "./parse-txt";

export type ChatMessage = { senderId: string; content: string; createdAt: string };

export type ChatTranscript = {
  messages: TranscriptMessage[];
  /** 出現過的發言者（去重、依第一次出現順序） */
  speakers: { speakerRaw: string; memberId: string }[];
  /** 最後一則訊息的日期（Asia/Taipei）＝換算「明天」「下週五」的預設依據 */
  meetingDate: string;
  /** 最後一則訊息的 createdAt；下次匯入同一個聊天室只讀比它新的 */
  until: string;
  /** 超過 MAX_MESSAGES 被捨棄的舊訊息數 */
  dropped: number;
};

/** 逐字稿的名字欄位上限（TranscriptMessage.speakerRaw） */
const NAME_MAX = 20;

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function taipei(iso: string): { date: string; time: string } {
  const p = Object.fromEntries(parts.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/**
 * messages 要依時間由舊到新；空陣列回 null（沒有可以整理的訊息）。
 * - 超過 MAX_MESSAGES 只保留最新的（與逐字稿上傳相同）
 * - 發言者就是組員，memberId 直接帶入，不需要發言者對應
 * - 每一句都帶自己的日期與時間（Asia/Taipei），讓 AI 知道「明天」是哪一天說的
 */
export function chatToTranscript(
  messages: ChatMessage[],
  members: { id: string; displayName: string }[],
): ChatTranscript | null {
  if (messages.length === 0) return null;
  const kept = messages.slice(-MAX_MESSAGES);
  const nameById = new Map(members.map((m) => [m.id, m.displayName.trim().slice(0, NAME_MAX)]));
  const speakers = new Map<string, string>();
  const lines = kept.map((m, idx): TranscriptMessage => {
    const speakerRaw = nameById.get(m.senderId) || "組員";
    if (!speakers.has(m.senderId)) speakers.set(m.senderId, speakerRaw);
    const { date, time } = taipei(m.createdAt);
    return { idx, time, speakerRaw, memberId: m.senderId, text: m.content.trim(), date };
  });
  const last = kept.at(-1)!;
  return {
    messages: lines,
    speakers: [...speakers].map(([memberId, speakerRaw]) => ({ speakerRaw, memberId })),
    meetingDate: lines.at(-1)!.date!,
    until: last.createdAt,
    dropped: messages.length - kept.length,
  };
}
