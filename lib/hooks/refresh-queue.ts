// 把一連串資料變動合併成最少次的重新讀取（useLiveRefresh 用）。純邏輯，測試：tests/unit/refresh-queue.test.ts
//
// - 第一個變動後等 delayMs，期間的變動合併成同一次
// - 同一時間只讀一次：讀取中又有變動，等讀完再補讀一次（不管中間來了幾個）
// - 分頁在背景時先記著，回到前景才讀
import type { Database } from "@/lib/supabase/types";

export type LiveChange = {
  table: keyof Database["public"]["Tables"];
  event: "INSERT" | "UPDATE" | "DELETE";
  /** 變動後的資料列；DELETE 沒有 */
  row: Readonly<Record<string, unknown>> | null;
};
/** null = 不知道變了什麼（斷線重連、離開太久），要全部重新讀取 */
export type LiveChanges = readonly LiveChange[] | null;

/** 呼叫端沒有回傳 Promise（不知道何時讀完）時，兩次讀取至少隔這麼久 */
export const UNKNOWN_DURATION_MS = 700;
/** 讀取卡住時最多等這麼久，之後的變動照樣會更新 */
export const MAX_WAIT_MS = 10_000;

export function createRefreshQueue({
  run,
  delayMs,
  isHidden,
}: {
  run: (changes: LiveChanges) => unknown;
  delayMs: number;
  isHidden: () => boolean;
}) {
  let pending: LiveChange[] = [];
  let all = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let release: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let stopped = false;

  const schedule = () => {
    if (stopped || running || timer || isHidden() || (!all && pending.length === 0)) return;
    timer = setTimeout(flush, delayMs);
  };

  function flush() {
    timer = null;
    if (stopped || isHidden()) return;
    const changes = all ? null : pending;
    pending = [];
    all = false;
    running = true;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (release) clearTimeout(release);
      release = null;
      running = false;
      schedule();
    };
    let result: unknown;
    try {
      result = run(changes);
    } catch {
      // 讀取失敗由頁面自己顯示；這裡只要確保之後還會更新
    }
    if (result instanceof Promise) {
      release = setTimeout(finish, MAX_WAIT_MS);
      result.then(finish, finish);
    } else {
      release = setTimeout(finish, UNKNOWN_DURATION_MS);
    }
  }

  return {
    /** 收到一筆變動；null = 全部重新讀取 */
    push(change: LiveChange | null) {
      if (stopped) return;
      if (change === null) all = true;
      else if (!all) pending.push(change);
      schedule();
    },
    /** 分頁回到前景：補讀背景期間記下的變動 */
    resume: schedule,
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (release) clearTimeout(release);
    },
  };
}
