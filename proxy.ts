// Next.js 16 的 proxy（以前叫 middleware）。只負責刷新登入 session。
import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // 排除靜態檔、圖片與 API。API 不用在這裡驗證：每支 Route Handler 第一步就呼叫 requireUser／requireMember，
    // 那裡會驗證登入並刷新 session cookie；經過 proxy 只是每個請求多問一次 Auth 伺服器
    "/((?!_next/static|_next/image|favicon.ico|samples/|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
