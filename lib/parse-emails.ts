/** 用逗號、分號、空白或換行分隔的 Email → 陣列（建立專題、「其他」頁改助教信箱共用） */
export function parseEmails(value: unknown): string[] {
  return String(value ?? "")
    .split(/[,;，；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
