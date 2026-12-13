"use client";

// 資料有變動時自動更新畫面（spec-changes #36）。owner：B，全組共用
//
//   // Server Component 畫的頁面：有變動就 router.refresh()
//   useLiveRefresh([{ table: "tasks", filter: `project_id=eq.${pid}` }]);
//
//   // 自己用 client 讀資料的頁面：傳入重新讀取的函式
//   useLiveRefresh([{ table: "milestones", filter: `project_id=eq.${pid}` }], reload);
//
// - 資料表要在 supabase_realtime publication 裡，並受 RLS 保護（只收得到自己看得到的列）
// - 300 ms 內的多次變動只更新一次；onChange 回傳 Promise 的話，讀完之前不會再讀第二次（最多補一次）
// - onChange 會收到這次合併了哪些變動（null = 不確定，全部重讀），可以只重新讀取有關的部分
// - 分頁在背景時不讀取，切回前景才補讀；離開超過 30 秒或斷線重連會全部更新一次
// - relevant 回傳 false 的變動直接忽略
// - Realtime 的 DELETE 事件不支援 filter，刪除後的畫面可能要等下一次更新
// - Server Component 裡用 <LiveRefresh sources={[…]} />（components/nav/LiveRefresh.tsx）
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { createRefreshQueue, type LiveChange, type LiveChanges } from "@/lib/hooks/refresh-queue";
import { logRefresh } from "@/lib/hooks/refresh-log";
import { MOCK_CHANGED_EVENT } from "@/lib/mock-week2";
import type { Database } from "@/lib/supabase/types";

export type LiveSource = {
  table: keyof Database["public"]["Tables"];
  /** 例如 `project_id=eq.${pid}` */
  filter?: string;
};

const DELAY_MS = 300;
/** 離開這麼久才回來：背景期間連線可能被瀏覽器暫停，一律重新讀取 */
const AWAY_MS = 30_000;
// 同一個頁面可能有好幾個訂閱，topic 不能重複
let sequence = 0;

export function useLiveRefresh(
  sources: readonly LiveSource[],
  onChange?: (changes: LiveChanges) => unknown,
  {
    enabled = true,
    relevant,
  }: { enabled?: boolean; relevant?: (change: LiveChange) => boolean } = {},
) {
  const router = useRouter();
  const update = useEffectEvent((changes: LiveChanges): unknown => {
    if (onChange) return onChange(changes);
    router.refresh();
  });
  const isRelevant = useEffectEvent((change: LiveChange) => relevant?.(change) ?? true);
  // 用內容比對，呼叫端每次 render 傳新陣列也不會重新訂閱
  const key = JSON.stringify(sources);

  useEffect(() => {
    const hasEnv =
      !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!enabled) return;
    if (!hasEnv) {
      // Mock 模式沒有 Realtime：假資料變動時自己發事件
      const onMock = () => void update(null);
      window.addEventListener(MOCK_CHANGED_EVENT, onMock);
      return () => window.removeEventListener(MOCK_CHANGED_EVENT, onMock);
    }

    const db = createClient();
    let stopped = false;
    let joinedBefore = false;
    let hiddenAt: number | null = document.visibilityState === "hidden" ? Date.now() : null;

    const queue = createRefreshQueue({
      delayMs: DELAY_MS,
      isHidden: () => document.visibilityState === "hidden",
      run: (changes) => {
        logRefresh("run", changes === null ? ["*"] : [...new Set(changes.map((c) => c.table))]);
        return update(changes);
      },
    });
    const onVisible = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt ??= Date.now();
        return;
      }
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      if (away >= AWAY_MS) queue.push(null);
      else queue.resume();
    };

    const channel = db.channel(`live-refresh:${++sequence}`);
    for (const { table, filter } of JSON.parse(key) as LiveSource[]) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, ...(filter ? { filter } : {}) },
        (payload: { eventType: LiveChange["event"]; new: object }) => {
          logRefresh("change", [table]);
          const change: LiveChange = {
            table,
            event: payload.eventType,
            row: payload.eventType === "DELETE" ? null : (payload.new as Record<string, unknown>),
          };
          if (isRelevant(change)) queue.push(change);
        },
      );
    }
    // 先帶上登入的 token，否則 RLS 會把事件全部濾掉
    db.realtime
      .setAuth()
      .catch(() => undefined)
      .then(() => {
        if (stopped) return;
        channel.subscribe((status) => {
          if (status !== "SUBSCRIBED") return;
          if (joinedBefore) queue.push(null); // 重新連上：補回斷線期間的變動
          joinedBefore = true;
        });
      });
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      queue.stop();
      document.removeEventListener("visibilitychange", onVisible);
      void db.removeChannel(channel);
    };
  }, [key, enabled]);
}
