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

/**
 * 有新訊息的聊天室排最上面（12/13 組上回饋）：依最後一則訊息的時間，新的在前；
 * 還沒有訊息的用聊天室建立時間。一樣新時全組在前，再照傳進來的順序。
 */
export function sortChannels<T extends ChatChannel & { activityAt?: string }>(
  channels: readonly T[],
): T[] {
  const at = (c: T) => (c.activityAt ? Date.parse(c.activityAt) : 0);
  return channels
    .map((c, i) => ({ c, i }))
    .sort((a, b) => at(b.c) - at(a.c) || Number(b.c.isDefault) - Number(a.c.isDefault) || a.i - b.i)
    .map(({ c }) => c);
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

/** 每間聊天室各自「讀到哪裡」之後的訊息（PostgREST 的 or 條件） */
export function unreadFilter(channels: readonly { id: string; since: string }[]): string {
  return channels
    .map(({ id, since }) => `and(channel_id.eq.${id},created_at.gt."${since}")`)
    .join(",");
}
