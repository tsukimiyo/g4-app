// POST /auth/signout — 登出後導回登入前首頁。owner：B（W1）
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const { origin } = new URL(request.url);
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch {
    // 沒設定 Supabase 環境變數時沒有 session 可清，直接導回首頁
  }
  // 303：把 POST 改成 GET 導向
  return NextResponse.redirect(`${origin}/`, 303);
}
