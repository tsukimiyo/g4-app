// demo 用的紅色事件方案快取（LLM_USE_CACHE=1）。owner：E
// 和分工抽取的快取放在一起（eval/cache-demo/，由 `pnpm eval --proposals-demo --save-cache` 產生並 commit），
// 讀取一樣用 eval/cache-demo/index.ts 的 import（說明見 lib/agent/demo-cache.ts）。
//
// 每次 demo 都是新專題，id、日期和存快取時不同，所以：
// - key 只用情境、問題任務標題、負責人與組員的名字、@AI 指示計算（不含 id、進度、日期）
// - 檔案記下當時的組員 id → 名字、其他任務 key → 標題，讀取時換成這次的 id 與 key
// - 截止日依「存快取那天 → 這次的今天」平移同樣的天數（時光機快轉後也對得上）
import "server-only";
import { createHash } from "node:crypto";
import { DEMO_CACHE } from "@/eval/cache-demo";
import type { EventSituation } from "@/lib/agent/event-card";
import { LlmEventProposals } from "@/lib/agent/schemas/event-proposals";

export type ProposalsCacheFile = {
  kind: "proposals";
  key: string;
  promptVersion: string;
  model: string;
  createdAt: string;
  /** 存快取時的「今天」（YYYY-MM-DD），用來平移截止日 */
  today: string;
  members: { id: string; name: string }[];
  otherTasks: { key: string; title: string }[];
  output: LlmEventProposals;
};

export function proposalsCacheKey(input: {
  situation: EventSituation;
  problemTitle: string;
  ownerNames: string[];
  memberNames: string[];
  instruction: string | null;
}): string {
  const payload = JSON.stringify({
    situation: input.situation,
    problem: input.problemTitle.trim(),
    owners: [...input.ownerNames].sort(),
    members: [...input.memberNames].sort(),
    instruction: input.instruction?.trim() ?? "",
  });
  return `p${createHash("sha256").update(payload).digest("hex").slice(0, 16)}`;
}

/** 找不到（或那個 key 不是方案快取）回 null；內容壞掉則丟錯（demo 前就該發現） */
export function readProposalsCache(
  key: string,
  cache: Record<string, unknown> = DEMO_CACHE,
): ProposalsCacheFile | null {
  if (!Object.hasOwn(cache, key)) return null;
  const file = cache[key] as ProposalsCacheFile;
  if (file.kind !== "proposals") return null;
  return { ...file, output: LlmEventProposals.parse(file.output) };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ymdToMs = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
const shiftYmd = (ymd: string, days: number) =>
  new Date(ymdToMs(ymd) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * 換成這次的組員 id（用名字對）、其他任務的 key（用標題對）、截止日平移。
 * 對不到的 id 原樣保留、對不到的任務 key 換成不存在的 key，之後 cleanEventProposals() 會丟掉。
 */
export function remapCachedProposals(
  file: Pick<ProposalsCacheFile, "members" | "otherTasks" | "today" | "output">,
  now: {
    members: { id: string; name: string }[];
    otherTasks: { key: string; title: string }[];
    today: string;
  },
): LlmEventProposals {
  const idByName = new Map(now.members.map((m) => [m.name, m.id]));
  const ids = new Map(file.members.map((m) => [m.id, idByName.get(m.name) ?? m.id]));
  const keyByTitle = new Map(now.otherTasks.map((t) => [t.title, t.key]));
  const keys = new Map(
    file.otherTasks.map((t) => [t.key.toLowerCase(), keyByTitle.get(t.title) ?? "missing"]),
  );
  const days = Math.round((ymdToMs(now.today) - ymdToMs(file.today)) / DAY_MS);

  return {
    proposals: file.output.proposals.map((p) => ({
      ...p,
      changes: p.changes.map((c) => {
        const target = c.target.trim().toLowerCase();
        return {
          ...c,
          target:
            target === "problem" || target === "new" ? target : (keys.get(target) ?? "missing"),
          owners:
            c.owners?.map((o) => ({ ...o, memberId: ids.get(o.memberId) ?? o.memberId })) ?? null,
          deadline:
            c.deadline && /^\d{4}-\d{2}-\d{2}$/.test(c.deadline) && days !== 0
              ? shiftYmd(c.deadline, days)
              : c.deadline,
        };
      }),
    })),
  };
}
