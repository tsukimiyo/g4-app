// 助教查看頁的連結：/ta/<專題 id>.<簽章>。拿到連結的人不用登入就能看，改過或亂猜的連結無效。owner：B／D
// 簽章用伺服器的 SUPABASE_SECRET_KEY 算（不用多一個環境變數）；換了那把 key，舊連結就會失效。
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { id } from "@/lib/schemas/common";

const sign = (projectId: string) =>
  createHmac("sha256", serverEnv.supabaseSecretKey())
    .update(`ta-contribution:${projectId}`)
    .digest("base64url");

export const taPath = (projectId: string) => `/ta/${projectId}.${sign(projectId)}`;

/** 有效 → 專題 id；無效 → null */
export function projectIdFromTaToken(token: string): string | null {
  const [pid = "", signature = "", ...rest] = token.split(".");
  if (rest.length > 0 || !id.safeParse(pid).success) return null;
  const given = Buffer.from(signature);
  const expected = Buffer.from(sign(pid));
  return given.length === expected.length && timingSafeEqual(given, expected) ? pid : null;
}
