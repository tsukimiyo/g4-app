// 登入後要回去的網址：只允許站內路徑，避免 open redirect。
export function safeNext(value: string | string[] | null | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  if (v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\")) return v;
  return "/";
}
