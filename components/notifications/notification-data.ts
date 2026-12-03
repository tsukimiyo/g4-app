// 導覽列「個人」的紅點：這台裝置上次看個人頁之後，新來的未讀通知數。owner：B
// 通知內容顯示在個人頁「待處理」（A，spec-changes #34）。這裡只讀不寫，不會替使用者標記已讀。
import { MOCK_MODE } from "@/lib/mock-mode";
import { mockNotifications } from "@/lib/mock-week2";
import { id as idSchema } from "@/lib/schemas/common";
import { createClient } from "@/lib/supabase/client";

const seenKey = (pid: string) => `g4-app:personal:last-seen:${pid}`;
const NEVER = "1970-01-01T00:00:00Z";

function lastSeen(pid: string): string {
  try {
    return localStorage.getItem(seenKey(pid)) ?? NEVER;
  } catch {
    return NEVER; // 瀏覽器封鎖儲存空間
  }
}

/** 打開個人頁時呼叫 */
export function rememberPersonalSeen(pid: string) {
  try {
    localStorage.setItem(seenKey(pid), new Date().toISOString());
  } catch {
    // 存不了就只是紅點不會消失
  }
}

/** 讀不到時當成 0，不要讓導覽列壞掉 */
export async function countNewNotifications(pid: string): Promise<number> {
  const since = lastSeen(pid);
  if (MOCK_MODE) {
    return mockNotifications.filter((n) => !n.readAt && Date.parse(n.createdAt) > Date.parse(since))
      .length;
  }
  if (!idSchema.safeParse(pid).success) return 0;
  try {
    const { count } = await createClient()
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("project_id", pid)
      .is("read_at", null)
      .gt("created_at", since);
    return count ?? 0;
  } catch {
    return 0;
  }
}
