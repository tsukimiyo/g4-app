// demo 用的 LLM 回應快取（LLM_USE_CACHE=1）。owner：E
// 檔案放在 eval/cache-demo/<key>.json，由 `pnpm eval -- --save-cache` 產生並 commit。
//
// 每次 demo 都會建新專題，組員 id 和存快取時不同，所以：
// - key 只用逐字稿本身（時間、原始名字、內容）＋討論日期計算，不含組員 id
// - 檔案裡記下當時每個 id 的名字與逐字稿裡的原始名字，讀取時再換成這次的 id
import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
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

/** 找不到檔案回 null；檔案壞掉則丟錯（demo 前就該發現） */
export async function readDemoCache(key: string): Promise<DemoCacheFile | null> {
  let text: string;
  try {
    text = await readFile(path.join(CACHE_DIR, `${key}.json`), "utf8");
  } catch {
    return null;
  }
  const file = JSON.parse(text) as DemoCacheFile;
  return { ...file, output: LlmDivisionOutput.parse(file.output) };
}

export async function writeDemoCache(file: DemoCacheFile): Promise<string> {
  await mkdir(CACHE_DIR, { recursive: true });
  const filePath = path.join(CACHE_DIR, `${file.key}.json`);
  await writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`, "utf8");
  return filePath;
}
