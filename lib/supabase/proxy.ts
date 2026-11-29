// 每個請求都刷新 Supabase 登入 session（由根目錄的 proxy.ts 呼叫）。
// 未登入的人進 /p/**、/join/** 會導去 /login。
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // 還沒設定 .env.local 時讓畫面照常顯示（方便只做 UI 的組員），不要整站壞掉
  if (!url || !key) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // 不要在 createServerClient 和 getUser 之間加其他程式，否則 session 可能不會刷新
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // 未登入的人進入 /p/**、/join/** 時導向 /login?next=<原網址>（/ta/** 是助教連結，不擋）
  const { pathname, search } = request.nextUrl;
  const needsLogin = pathname.startsWith("/p/") || pathname.startsWith("/join/");
  if (!user && needsLogin) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    const redirect = NextResponse.redirect(loginUrl);
    // 帶上剛才刷新 session 時寫入的 cookie，否則會被丟掉
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return response;
}
