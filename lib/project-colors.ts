// 專題一覽的卡片底色：看起來隨機、但同一個專題每次都一樣的低飽和度顏色。owner：B
const HUES = 12;

/** 傳入由舊到新的專題 id：顏色用 id 決定，撞色時換下一個沒用過的，新增專題不會改變舊專題的顏色 */
export function projectHues(idsOldestFirst: readonly string[]): Map<string, number> {
  const result = new Map<string, number>();
  const used = new Set<number>();
  for (const id of idsOldestFirst) {
    let slot = 0;
    for (const ch of id) slot = (slot * 31 + ch.codePointAt(0)!) % 9973;
    slot %= HUES;
    // 一次跳 5 格（和 12 互質），撞色時會跳到差很多的顏色
    while (used.has(slot) && used.size < HUES) slot = (slot + 5) % HUES;
    used.add(slot);
    result.set(id, (slot * 360) / HUES);
  }
  return result;
}

export const projectCardStyle = (hue: number) => ({
  backgroundColor: `oklch(0.91 0.032 ${hue})`,
  borderColor: `oklch(0.8 0.04 ${hue})`,
});
