// GET /auth/callback — Google 登入與重設密碼信的連結會導回這裡，把 code 換成 session cookie。
// owner：B
// Supabase Dashboard → Authentication → URL Configuration 要加上
//   http://localhost:3000/** 與 https://<vercel 網域>/**（預覽網址可用 https://*-<team>.vercel.app/**）
import { NextResponse } from "next/server";
import { safeNext } from "@/lib/auth/next-path";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }
  const failed = next === "/reset-password" ? "/forgot-password?error=link" : "/login?error=auth";
  return NextResponse.redirect(new URL(failed, origin));
}
