// owner: A | Channel selection and chat import; B's chat UI is unchanged.
import { createClient } from "@/lib/supabase/client";
import { mockChannels, mockMe, mockMessages } from "@/lib/mock-week2";
import { ImportResult, SpeakerMappingInput, ApiErrorBody } from "@/lib/schemas/api";
import { ChatImportInput } from "@/lib/schemas/week2-imports";
import { chatToTranscript } from "@/lib/transcript/chat-to-transcript";
import { Week2ApiError } from "./week2-milestone-api";

export type ImportChannel = { id: string; name: string; allowAi: boolean; isPrivate: boolean };
export async function loadImportChannels(pid: string, mock: boolean): Promise<ImportChannel[]> {
  if (mock)
    return mockChannels
      .filter((c) => !c.isPrivate || c.memberIds.includes(mockMe.id))
      .map(({ id, name, allowAi, isPrivate }) => ({ id, name, allowAi, isPrivate }));
  const { data, error } = await createClient()
    .from("channels")
    .select("id,name,allow_ai,is_private")
    .eq("project_id", pid)
    .order("created_at");
  if (error) throw new Error("無法讀取聊天室，請稍後再試。");
  return data.map((c) => ({
    id: c.id,
    name: c.name,
    allowAi: c.allow_ai,
    isPrivate: c.is_private,
  }));
}

export function chatMapping(result: ImportResult): SpeakerMappingInput {
  if (
    !result.autoMapped ||
    !result.meetingDate ||
    !result.speakers.length ||
    result.speakers.some((s) => !s.suggestedMemberId)
  )
    throw new Error("聊天室發言者對應不完整，請重新進入確認。");
  return SpeakerMappingInput.parse({
    meetingDate: result.meetingDate,
    mappings: result.speakers.map((s) => ({
      speakerRaw: s.speakerRaw,
      memberId: s.suggestedMemberId,
    })),
  });
}

export async function importMilestoneChat(
  pid: string,
  mid: string,
  channelId: string,
  lockToken: string,
  fetcher = fetch,
) {
  const response = await fetcher(`/api/projects/${encodeURIComponent(pid)}/imports/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ChatImportInput.parse({ channelId, milestoneId: mid, lockToken })),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = ApiErrorBody.safeParse(body);
    if (parsed.success)
      throw new Week2ApiError(parsed.data.error.code, parsed.data.error.message, response.status);
    throw new Error(`聊天室匯入失敗（HTTP ${response.status}）`);
  }
  return ImportResult.parse(body);
}

// In-memory demo only, like B's chat fixtures. Advance cursor only after extraction succeeds.
const mockUntil = new Map<string, string>();
export function prepareMockChatImport(
  channelId: string,
  members: { id: string; displayName: string }[],
) {
  const channel = mockChannels.find(
    (c) => c.id === channelId && (!c.isPrivate || c.memberIds.includes(mockMe.id)),
  );
  if (!channel) throw new Error("找不到這個聊天室");
  if (!channel.allowAi) throw new Error("這個聊天室沒有開啟 AI 讀取聊天紀錄");
  const until = mockUntil.get(channelId);
  const transcript = chatToTranscript(
    (mockMessages[channelId] ?? [])
      .filter(
        (m) =>
          !m.file && m.content.trim() && (!until || Date.parse(m.createdAt) > Date.parse(until)),
      )
      .sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id),
      ),
    members,
  );
  if (!transcript) throw new Error("上次整理成分工之後，聊天室還沒有新的訊息");
  const result = ImportResult.parse({
    importId: crypto.randomUUID(),
    messageCount: transcript.messages.length,
    meetingDate: transcript.meetingDate,
    autoMapped: true,
    speakers: transcript.speakers.map((s) => ({
      speakerRaw: s.speakerRaw,
      suggestedMemberId: s.memberId,
      matchedBy: "exact",
    })),
  });
  return {
    result,
    complete: () => {
      mockUntil.set(channelId, transcript.until);
    },
  };
}
