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
// - 300 ms 內的多次變動只更新一次；分頁切回前景、斷線重連時也會更新一次
// - Realtime 的 DELETE 事件不支援 filter，刪除後的畫面可能要等下一次更新
// - Server Component 裡用 <LiveRefresh sources={[…]} />（components/nav/LiveRefresh.tsx）
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { MOCK_CHANGED_EVENT } from "@/lib/mock-week2";
import type { Database } from "@/lib/supabase/types";

export type LiveSource = {
  table: keyof Database["public"]["Tables"];
  /** 例如 `project_id=eq.${pid}` */
  filter?: string;
};

const DELAY_MS = 300;
// 同一個頁面可能有好幾個訂閱，topic 不能重複
let sequence = 0;

export function useLiveRefresh(
  sources: readonly LiveSource[],
  onChange?: () => void,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const router = useRouter();
  const update = useEffectEvent(() => {
    if (onChange) onChange();
    else router.refresh();
  });
  // 用內容比對，呼叫端每次 render 傳新陣列也不會重新訂閱
  const key = JSON.stringify(sources);

  useEffect(() => {
    const hasEnv =
      !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!enabled) return;
    if (!hasEnv) {
      // Mock 模式沒有 Realtime：假資料變動時自己發事件
      const onMock = () => update();
      window.addEventListener(MOCK_CHANGED_EVENT, onMock);
      return () => window.removeEventListener(MOCK_CHANGED_EVENT, onMock);
    }

    const db = createClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let joinedBefore = false;

    const schedule = () => {
      if (stopped || timer) return;
      timer = setTimeout(() => {
        timer = null;
        update();
      }, DELAY_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") schedule();
    };

    const channel = db.channel(`live-refresh:${++sequence}`);
    for (const { table, filter } of JSON.parse(key) as LiveSource[]) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, ...(filter ? { filter } : {}) },
        schedule,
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
          if (joinedBefore) schedule(); // 重新連上：補回斷線期間的變動
          joinedBefore = true;
        });
      });
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      void db.removeChannel(channel);
    };
  }, [key, enabled]);
}
