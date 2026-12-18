// 姓氏＋名字 ↔ 顯示名稱（12/19 組上決議：名字改成分開填姓氏、名字，會顯示在貢獻表上）
// 資料庫仍只存一個 display_name：中文直接接起來（張程翔），英文中間加空格（Wang Amy）
// 測試：tests/unit/person-name.test.ts

const CJK = /[㐀-鿿豈-﫿]/;

/** 姓氏、名字 → 顯示名稱 */
export function joinName(family: string, given: string): string {
  const f = family.trim();
  const g = given.trim();
  if (!f || !g) return f || g;
  return CJK.test(f.at(-1)!) && CJK.test(g[0]!) ? `${f}${g}` : `${f} ${g}`;
}

/** 既有的顯示名稱 → 預填的姓氏、名字（猜不準也沒關係，使用者可以改） */
export function splitName(name: string): { family: string; given: string } {
  const n = name.trim();
  const space = n.indexOf(" ");
  if (space > 0) return { family: n.slice(0, space), given: n.slice(space + 1).trim() };
  if (n.length >= 2 && CJK.test(n[0]!)) return { family: n[0]!, given: n.slice(1) };
  return { family: "", given: n };
}
