// 登入後要回去的網址。owner：B

/** 只允許站內路徑，避免 open redirect */
export function safeNext(value: string | string[] | null | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  if (v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\")) return v;
  return "/";
}

/** 在登入、註冊等頁之間切換時帶著 next */
export function withNext(path: string, next: string): string {
  return next === "/" ? path : `${path}?next=${encodeURIComponent(next)}`;
}

/** 登入成功先到這裡：第一次登入的人會被帶去設定個人資料，其他人直接到 next */
export function afterLoginPath(next: string): string {
  return `/auth/continue?next=${encodeURIComponent(next)}`;
}
