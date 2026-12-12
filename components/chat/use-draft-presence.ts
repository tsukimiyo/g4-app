"use client";

// 誰也打開了這份草稿（canvas 的「品妤、柏翰 也在編輯這份草稿」）。owner：E
// 用 Supabase Realtime presence，不寫資料庫；連不上就當作沒有人，不影響編輯。
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** 回傳其他組員的 member id（不含自己） */
export function useDraftPresence(mid: string, meId: string | null): string[] {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    if (!meId) return;
    const db = createClient();
    let channel: ReturnType<typeof db.channel> | null = null;
    // 晚一點再連：剛收起又展開時，等上一個同名頻道先關掉
    const timer = setTimeout(() => {
      const joined = db.channel(`chat-draft:${mid}`, { config: { presence: { key: meId } } });
      channel = joined;
      joined
        .on("presence", { event: "sync" }, () =>
          setIds(Object.keys(joined.presenceState()).filter((id) => id !== meId)),
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") void joined.track({ at: Date.now() });
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      if (channel) void db.removeChannel(channel);
    };
  }, [mid, meId]);
  return ids;
}
