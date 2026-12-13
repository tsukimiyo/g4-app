// 需要協調事件的同步時機。owner：D（lib/events/machine.ts 的 syncEvents）
//
// 以前每次讀個人頁都完整同步一次（約 10 個查詢），一有變動全組同時重讀就會塞車。現在：
// - 會影響事件的寫入（回報、重新回報、檢查、頻率、分工、Milestone 日期）呼叫 syncEventsSoon
// - 讀取時同一個專題 15 秒內只同步一次（時間到了才成立的情況，例如截止日剛過）；排程照舊當備援
// 事件有變動時，Realtime 會通知全組重新讀取。狀態只在同一個伺服器執行個體內有效，
// 不同執行個體最多各跑一次；syncEvents 本身重跑或同時跑都只會做一次。
import "server-only";
import { after } from "next/server";
import { syncEvents } from "@/lib/events/machine";
import { createSyncGate } from "@/lib/events/sync-gate";
import { bestEffort } from "@/lib/notifications/notify";
import { createAdminClient } from "@/lib/supabase/admin";

const TTL_MS = 15_000;

// 各個 route 可能各自載入一份模組，放在 globalThis 才會共用
const shared = globalThis as typeof globalThis & {
  __g4EventSyncGate?: ReturnType<typeof createSyncGate>;
};
const gate = (shared.__g4EventSyncGate ??= createSyncGate(
  (pid) => syncEvents(createAdminClient(), Date.now(), pid),
  { ttlMs: TTL_MS },
));

/** 寫入成功後呼叫：馬上開始同步但不讓使用者等；失敗只記錄，由讀取或排程補上 */
export function syncEventsSoon(projectId: string): void {
  const done = bestEffort(() => gate.request(projectId));
  after(() => done);
}

export const ensureEventsFresh = (projectId: string) => gate.ensureFresh(projectId);
