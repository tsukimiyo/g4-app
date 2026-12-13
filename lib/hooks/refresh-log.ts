// 自動更新的紀錄（量效能、比較修改前後用）。預設關閉，不影響一般使用者。
//
// 開啟：在瀏覽器 console 執行 localStorage.setItem("g4:refresh-log", "1") 後重新整理。
// 查看：performance.getEntriesByType("mark").filter((m) => m.name.startsWith("live-refresh:"))
//       或 DevTools → Performance 的 Timings。正式站也能用。
// - live-refresh:change 收到一筆資料變動（detail.tables 是哪張表）
// - live-refresh:run    真的重新讀取一次（detail.tables 是這次合併了哪些表）
export type RefreshStage = "change" | "run";

export function logRefresh(stage: RefreshStage, tables: readonly string[]) {
  try {
    if (localStorage.getItem("g4:refresh-log") !== "1") return;
    performance.mark(`live-refresh:${stage}`, { detail: { tables, path: location.pathname } });
  } catch {
    // 瀏覽器封鎖儲存空間：不記錄
  }
}
