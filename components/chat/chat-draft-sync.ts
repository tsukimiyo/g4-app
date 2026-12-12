// 聊天室草稿「大家都能改」的同步方式。owner：E
//
// 伺服器規定寫草稿要持有 Milestone 編輯權（C，spec-changes #31），一次只有一個人。
// 這裡不在打開草稿時佔著它，而是每次儲存才拿：拿到 → 讀最新草稿 → 合併 → 存 → 立刻放掉，通常不到一秒。
// 整段 AI 整理會一直拿著，整理完才放。有人在分工頁編輯時（A 的頁面會一直持有），就等到對方離開。
import {
  acquireMilestoneLease,
  releaseMilestoneLease,
  renewMilestoneLease,
  LEASE_RENEW_MS,
  type HeldLease,
  type MilestoneScope,
} from "@/components/division/week2-milestone-api";
import { Week2Draft } from "@/lib/schemas/week2-division";
import { createClient } from "@/lib/supabase/client";

/** 草稿已經被提交（或刪掉），不能再存進去 */
export class DraftClosedError extends Error {
  constructor() {
    super("這份草稿已經提交了。");
  }
}

/** 等編輯權時元件已經關掉 */
export class LeaseCancelledError extends Error {}

const QUICK_RETRIES = 4;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 拿到編輯權後執行 run，結束（成功或失敗）就放掉。
 * 別人正在存只會擋一下，前幾次很快重試；還是拿不到就回報 onBlocked（誰拿著），之後每 2 秒再試。
 */
export async function withMilestoneLease<T>(
  scope: MilestoneScope,
  run: (token: string) => Promise<T>,
  {
    onBlocked,
    cancelled,
  }: { onBlocked: (editorName: string | null) => void; cancelled: () => boolean },
): Promise<T> {
  let lease: HeldLease | null = null;
  for (let attempt = 0; lease === null; attempt++) {
    if (cancelled()) throw new LeaseCancelledError();
    const result = await acquireMilestoneLease(scope);
    if (result.state === "held") {
      lease = result;
    } else {
      if (attempt >= QUICK_RETRIES) onBlocked(result.editorName);
      // 加一點隨機，免得兩個人一直同時重試
      await wait(attempt < QUICK_RETRIES ? 200 + Math.random() * 300 : 2000);
    }
  }
  const held = lease;
  onBlocked(null);
  const renew = setInterval(() => {
    void renewMilestoneLease(scope, held, 0).catch(() => undefined); // 真的失效時，寫入會被伺服器擋下
  }, LEASE_RENEW_MS);
  try {
    return await run(held.lockToken);
  } finally {
    clearInterval(renew);
    await releaseMilestoneLease(scope, held.lockToken).catch(() => undefined); // 最慢 2 分鐘後自動過期
  }
}

/** 這個 Milestone 開著的草稿；沒有（還沒開始或已提交）= null。只讀，不需要編輯權 */
export async function fetchOpenDraft({ pid, mid }: MilestoneScope): Promise<Week2Draft | null> {
  const { data, error } = await createClient()
    .from("division_drafts")
    .select("*")
    .eq("project_id", pid)
    .eq("milestone_id", mid)
    .eq("status", "draft")
    .maybeSingle();
  if (error) throw new Error("無法讀取分工草稿。");
  if (!data) return null;
  return Week2Draft.parse({
    id: data.id,
    projectId: data.project_id,
    milestoneId: data.milestone_id,
    version: data.version,
    source: data.source,
    importId: data.import_id,
    status: data.status,
    tasks: data.tasks,
    openQuestions: data.open_questions,
    updatedAt: data.updated_at,
  });
}
