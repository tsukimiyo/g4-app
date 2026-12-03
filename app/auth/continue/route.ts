// GET /auth/continue?next= — 登入成功後的第一站：還沒有個人資料就先去設定。owner：B（spec-changes #33）
import { NextResponse } from "next/server";
import { safeNext, withNext } from "@/lib/auth/next-path";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const next = safeNext(searchParams.get("next"));
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL(withNext("/login", next), origin));

  const { data, error } = await supabase
    .from("profiles")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  // 讀取失敗（例如資料庫還沒更新）不要擋住登入
  const target = !error && !data ? withNext("/profile", next) : next;
  return NextResponse.redirect(new URL(target, origin));
}
