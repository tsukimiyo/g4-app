// 聊天室的純函式與型別。owner：B（spec-changes #35）
export type ChatChannel = { id: string; name: string; isPrivate: boolean; isDefault: boolean };
export type ChatMessage = {
  id: string;
  senderId: string;
  content: string;
  createdAt: string;
  /** 附件；資料庫還沒有，目前只有 Mock 模式會出現 */
  file?: { name: string; url: string };
};

export const PAGE_SIZE = 50;

/** 全組排第一，其他照建立順序（傳進來的順序） */
export function sortChannels<T extends ChatChannel>(channels: readonly T[]): T[] {
  return [...channels].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

/** 依 id 去重複，舊到新 */
export function mergeMessages(
  existing: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
): ChatMessage[] {
  const byId = new Map([...existing, ...incoming].map((m) => [m.id, m]));
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id),
  );
}

/**
 * 併入「最新一頁」。離開太久、新訊息超過一頁時，中間會缺一段：
 * 這時直接換成最新一頁，缺的部分用「載入更早的訊息」補回來。
 */
export function mergeLatestPage(
  existing: readonly ChatMessage[],
  latest: readonly ChatMessage[],
  pageSize = PAGE_SIZE,
): { messages: ChatMessage[]; replaced: boolean } {
  const known = new Set(existing.map((m) => m.id));
  const replaced =
    existing.length > 0 && latest.length >= pageSize && !latest.some((m) => known.has(m.id));
  return { messages: mergeMessages(replaced ? [] : existing, latest), replaced };
}
