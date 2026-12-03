"use client";

// 放在 Server Component 畫的頁面裡：資料有變動就 router.refresh()。owner：B（spec-changes #36）
import { useLiveRefresh, type LiveSource } from "@/lib/hooks/use-live-refresh";

export function LiveRefresh({ sources }: { sources: LiveSource[] }) {
  useLiveRefresh(sources);
  return null;
}
