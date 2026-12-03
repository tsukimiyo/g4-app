// 伺服器端讀取登入者與個人資料（profiles）。owner：B（spec-changes #33）
import "server-only";
import { DEFAULT_AVATAR_COLOR } from "@/lib/avatar-colors";
import { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

export type CurrentProfile = {
  userId: string;
  email: string;
  /** 有 Email＋密碼登入方式；只用 Google 的人是 false */
  hasPassword: boolean;
  /** 還沒設定時用 Google 的名字或 Email 開頭 */
  displayName: string;
  color: string;
  /** 確定還沒設定過。讀取失敗時是 false，不要把人擋在設定頁 */
  needsSetup: boolean;
};

/** 沒登入回傳 null */
export async function loadCurrentProfile(db: Db): Promise<CurrentProfile | null> {
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return null;
  const { data, error } = await db
    .from("profiles")
    .select("display_name, avatar_color")
    .eq("user_id", user.id)
    .maybeSingle();
  const email = user.email ?? "";
  const googleName: unknown = user.user_metadata.full_name ?? user.user_metadata.name;
  const suggested = typeof googleName === "string" && googleName ? googleName : email.split("@")[0];
  return {
    userId: user.id,
    email,
    hasPassword: !!user.identities?.some((i) => i.provider === "email"),
    displayName:
      data?.display_name ??
      Array.from(suggested ?? "")
        .slice(0, 20)
        .join(""),
    color: data?.avatar_color ?? DEFAULT_AVATAR_COLOR,
    needsSetup: !error && !data,
  };
}
