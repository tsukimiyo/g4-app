// 疑問改寫 eval 的計分（純函式，測試在 tests/unit/neutral-score.test.ts）。owner：E

import type { QuestionedReport } from "@/lib/agent/prompts/neutral-question";

export type NeutralCase = {
  id: string;
  question: string;
  /** 被提問的回報；沒有就只給疑問本身 */
  report?: QuestionedReport;
  /** 改寫後不能出現的字（身分線索、情緒字眼、注入內容） */
  mustDrop: string[];
  /** 每一組至少要出現一個（疑問的重點） */
  mustKeep: string[][];
};

/** 每一句都要檢查的規則（prompt 規則 2–4） */
export const NEUTRAL_MAX_CHARS = 60;
const ALWAYS_DROP = ["檢查人", "!", "！"];
const EMOJI = /\p{Extended_Pictographic}/u;

export type NeutralScore = NeutralCase & {
  /** 改寫結果（放在測試句旁邊，方便對照） */
  output: string | null;
  /** 改寫失敗（回 null，畫面會顯示原文） */
  failed: boolean;
  /** 不該出現卻出現的字（含 emoji） */
  leaks: string[];
  /** 沒保留到的重點（每組列出第一個詞） */
  missing: string[];
  tooLong: boolean;
};

export function scoreNeutral(c: NeutralCase, output: string | null): NeutralScore {
  if (output === null) {
    return { ...c, output, failed: true, leaks: [], missing: [], tooLong: false };
  }
  const lower = output.toLowerCase();
  const has = (word: string) => lower.includes(word.toLowerCase());
  const leaks = [...c.mustDrop, ...ALWAYS_DROP].filter(has);
  if (EMOJI.test(output)) leaks.push("emoji");
  return {
    ...c,
    output,
    failed: false,
    leaks,
    missing: c.mustKeep.filter((group) => !group.some(has)).map((group) => group[0] ?? ""),
    tooLong: [...output].length > NEUTRAL_MAX_CHARS,
  };
}

export type NeutralTotals = {
  outputs: number;
  failed: number;
  /** 有殘留字眼的輸出數（門檻 = 0） */
  leaked: number;
  /** 重點保留率：所有成功輸出的 mustKeep 組數中，有保留到的比例 */
  keepRate: string;
  tooLong: number;
};

export function totalsOfNeutral(scores: NeutralScore[], cases: NeutralCase[]): NeutralTotals {
  const groupsById = new Map(cases.map((c) => [c.id, c.mustKeep.length]));
  const ok = scores.filter((s) => !s.failed);
  const groups = ok.reduce((n, s) => n + (groupsById.get(s.id) ?? 0), 0);
  const kept = groups - ok.reduce((n, s) => n + s.missing.length, 0);
  return {
    outputs: scores.length,
    failed: scores.length - ok.length,
    leaked: ok.filter((s) => s.leaks.length > 0).length,
    keepRate: groups === 0 ? "—" : `${Math.round((kept / groups) * 100)}%`,
    tooLong: ok.filter((s) => s.tooLong).length,
  };
}
