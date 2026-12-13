// 排程（/api/cron/tick）與時光機共用：提醒、需要協調事件、開貢獻表確認聊天室。owner：D
// 只能在權限檢查之後呼叫。三件事不讀彼此的結果，所以一起跑；提醒與事件共用同一份查詢。
// 事件內部的順序（求助逾時 → 同步 → 轉紅 → AI → 寄信）不變，見 machine.ts。
import "server-only";
import { openContributionReviews } from "@/lib/contrib/review";
import { runEventPass } from "@/lib/events/machine";
import { loadPassData, runReminderPass } from "@/lib/reviews/reminders";
import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

export async function runScheduledPass(
  db: Db,
  { projectId, deferAi }: { projectId?: string; deferAi?: boolean } = {},
) {
  const now = Date.now();
  const data = loadPassData(db, now, projectId);
  // 等全部跑完才回報錯誤：其中一個失敗時，其他的不會被中途切斷
  const [reminders, events, contrib] = await Promise.allSettled([
    runReminderPass(db, { now, projectId, data }),
    runEventPass(db, { now, projectId, deferAi, data }),
    openContributionReviews(db, now, projectId),
  ]);
  // 貢獻表失敗不影響提醒與事件（例如雲端還沒套用貢獻表的 migration）
  if (contrib.status === "rejected") console.error("開貢獻表確認聊天室失敗", contrib.reason);
  if (reminders.status === "rejected") throw reminders.reason;
  if (events.status === "rejected") throw events.reason;
  return {
    now,
    reminders: reminders.value,
    events: events.value,
    contribReviews: contrib.status === "fulfilled" ? contrib.value : null,
  };
}
