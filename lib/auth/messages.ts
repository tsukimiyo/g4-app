// Supabase Auth 的錯誤碼 → 中文訊息，以及註冊／重設密碼的前端檢查。owner：B（spec-changes #33）
export const MIN_PASSWORD_LENGTH = 8;

export function isEmail(value: string): boolean {
  return /^\S+@\S+\.\S+$/.test(value.trim());
}

/** 沒問題回傳 null */
export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `密碼至少要 ${MIN_PASSWORD_LENGTH} 個字`;
  if (password !== confirm) return "兩次輸入的密碼不一樣";
  return null;
}

export const ALREADY_REGISTERED = "這個 Email 已經註冊過，請直接登入";

const MESSAGES: Record<string, string> = {
  invalid_credentials: "Email 或密碼不正確",
  user_already_exists: ALREADY_REGISTERED,
  email_exists: ALREADY_REGISTERED,
  email_not_confirmed: "這個 Email 還沒完成驗證，請到信箱收驗證信",
  email_address_invalid: "Email 格式不正確",
  weak_password: "密碼太簡單，請換一個長一點的密碼",
  same_password: "新密碼不能和舊密碼相同",
  over_email_send_rate_limit: "寄信次數太多，請過一陣子再試",
  over_request_rate_limit: "嘗試次數太多，請過一陣子再試",
  signup_disabled: "目前沒有開放註冊",
  session_not_found: "連結已失效，請重新申請",
};

export function authMessage(error: unknown, fallback: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && MESSAGES[code]) return MESSAGES[code];
  return fallback;
}
