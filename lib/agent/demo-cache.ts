// demo 用的 LLM 回應快取（LLM_USE_CACHE=1）。owner：E
// 檔案放在 eval/cache-demo/<key>.json，由 `pnpm eval -- --save-cache` 產生並 commit。
// 讀取時用 eval/cache-demo/index.ts 的 import（同樣由 --save-cache 產生），不用 fs：
// Vercel 只會把 import 到的檔案打包進 serverless function，用 fs 讀的話部署後會找不到。
//
// 每次 demo 都會建新專題，組員 id 和存快取時不同，所以：
// - key 只用逐字稿本身（時間、原始名字、內容）＋討論日期計算，不含組員 id
// - 檔案裡記下當時每個 id 的名字與逐字稿裡的原始名字，讀取時再換成這次的 id
import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEMO_CACHE } from "@/eval/cache-demo";
import { LlmDivisionOutput } from "@/lib/agent/schemas/extract-division";
import type { TranscriptMessage } from "@/lib/schemas/transcript";

const CACHE_DIR = path.join(process.cwd(), "eval", "cache-demo");

type Member = { id: string; name: string };

export type CachedMember = { id: string; name: string; speakerRaws: string[] };

export type DemoCacheFile = {
  key: string;
  promptVersion: string;
  model: string;
  createdAt: string;
  members: CachedMember[];
  output: LlmDivisionOutput;
};

export function demoCacheKey(messages: TranscriptMessage[], meetingDate: string): string {
  const payload = JSON.stringify({
    meetingDate,
    messages: messages.map((m) => [m.time, m.speakerRaw, m.text]),
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

/** 記下每位組員在這份逐字稿裡用過哪些原始名字 */
export function describeMembers(members: Member[], messages: TranscriptMessage[]): CachedMember[] {
  return members.map((m) => ({
    ...m,
    speakerRaws: [
      ...new Set(messages.filter((msg) => msg.memberId === m.id).map((msg) => msg.speakerRaw)),
    ],
  }));
}

/**
 * 把快取裡舊的組員 id 換成這次的 id：
 * 先用逐字稿原始名字（發言者對應頁的結果）對，對不到再用組員名字對。
 * 都對不到的 id 原樣留著，之後 toDraftTasks 會把不在名單的 owner 移除。
 */
export function remapCachedOutput(
  file: Pick<DemoCacheFile, "members" | "output">,
  members: Member[],
  messages: TranscriptMessage[],
): LlmDivisionOutput {
  const idBySpeaker = new Map<string, string>();
  for (const msg of messages) if (msg.memberId) idBySpeaker.set(msg.speakerRaw, msg.memberId);
  const idByName = new Map(members.map((m) => [m.name, m.id]));

  const mapping = new Map<string, string>();
  for (const old of file.members) {
    const viaSpeaker = old.speakerRaws.map((s) => idBySpeaker.get(s)).find(Boolean);
    const next = viaSpeaker ?? idByName.get(old.name);
    if (next) mapping.set(old.id, next);
  }

  return {
    ...file.output,
    tasks: file.output.tasks.map((t) => ({
      ...t,
      owners: t.owners.map((o) => ({ ...o, memberId: mapping.get(o.memberId) ?? o.memberId })),
    })),
  };
}

/** 找不到快取回 null；內容壞掉則丟錯（demo 前就該發現） */
export async function readDemoCache(
  key: string,
  cache: Record<string, unknown> = DEMO_CACHE,
): Promise<DemoCacheFile | null> {
  if (!Object.hasOwn(cache, key)) return null;
  const file = cache[key] as DemoCacheFile;
  return { ...file, output: LlmDivisionOutput.parse(file.output) };
}

/** 分工抽取（DemoCacheFile）與紅色方案（ProposalsCacheFile）的快取都用這個寫 */
export async function writeDemoCache(
  file: DemoCacheFile | { kind: "proposals"; key: string },
): Promise<string> {
  await mkdir(CACHE_DIR, { recursive: true });
  const filePath = path.join(CACHE_DIR, `${file.key}.json`);
  await writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`, "utf8");

  // 重新產生 index.ts，app 才讀得到新的快取
  const keys = (await readdir(CACHE_DIR))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length));
  await writeFile(path.join(CACHE_DIR, "index.ts"), buildCacheIndexSource(keys), "utf8");
  return filePath;
}

/** eval/cache-demo/index.ts 的內容：每份快取一行 import；key 排序固定，重新產生時不會有多餘的 diff */
export function buildCacheIndexSource(keys: string[]): string {
  const sorted = [...new Set(keys)].sort();
  const header = [
    "// 由 `pnpm eval -- --save-cache` 自動產生，不要手改。owner：E",
    "// 用 import 讀快取，Vercel 部署時才會被打包（說明見 lib/agent/demo-cache.ts）",
  ];
  if (sorted.length === 0) {
    return [...header, "", "export const DEMO_CACHE: Record<string, unknown> = {};", ""].join("\n");
  }
  const prop = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));
  return [
    ...header,
    ...sorted.map((k, i) => `import c${i} from "./${k}.json";`),
    "",
    "export const DEMO_CACHE: Record<string, unknown> = {",
    ...sorted.map((k, i) => `  ${prop(k)}: c${i},`),
    "};",
    "",
  ].join("\n");
}
