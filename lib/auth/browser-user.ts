// 瀏覽器端「我是誰」：讀本機已登入的 session，不用每次都連到 Auth 伺服器。
// 只能拿來挑出自己的資料（例如哪一個組員是我）；能讀到什麼一律由資料庫 RLS 決定，
// 寫入一律由 API 的 requireUser／requireMember 檢查。伺服器端不可以用這個。
import { createClient } from "@/lib/supabase/client";

export async function browserUserId(): Promise<string | null> {
  const { data } = await createClient().auth.getSession();
  return data.session?.user.id ?? null;
}
