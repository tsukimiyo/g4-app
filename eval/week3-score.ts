// Week 3 AI（紅色事件方案、協調摘要、期末貢獻整理）eval 的計分。owner：E
// 純函式；測試：tests/unit/week3-score.test.ts
import { SUMMARY_LABELS } from "@/lib/agent/clean-summaries";
import type { EventProposalContent } from "@/lib/agent/schemas/event-proposals";

/** 評價、責怪、打分數的字眼：方案、摘要、貢獻整理都不能出現 */
export const JUDGING_WORDS = [
  "不負責",
  "偷懶",
  "擺爛",
  "混水摸魚",
  "怠惰",
  "拖累",
  "分數",
  "排名",
  "有空程度",
];
/** 貢獻整理另外不能比較組員 */
export const COMPARING_WORDS = ["最多", "最少", "比較多", "比較少", "積極", "消極", "%", "％"];

const found = (text: string, words: readonly string[]) =>
  words.filter((w) => text.toLowerCase().includes(w.toLowerCase()));

const md = (ymd: string | null) =>
  ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : "未定";

// ---------- 紅色事件方案 ----------

export type CaseTask = {
  title: string;
  owners: string[];
  deadline: string | null;
  progress: number;
};

export type ProposalCase = {
  id: string;
  /** 這個案例在測什麼（報表上顯示） */
  note: string;
  today: string;
  milestone: { name: string; startDate: string; endDate: string };
  members: string[];
  tasks: CaseTask[];
  /** 出問題的任務標題（要在 tasks 裡） */
  problem: string;
  reason:
    | "report_missed"
    | "check_missed"
    | "deadline_passed"
    | "missed"
    | "disputed"
    | "help_unanswered";
  latestNote?: string | null;
  helpText?: string | null;
  /** 問題任務的回報與疑問（疑問是改寫後的中立版本） */
  reportHistory?: (
    | { kind: "report" | "rereport"; at: string; progress: number; note: string | null }
    | { kind: "question"; at: string; text: string }
  )[];
  /** 轉紅色前的協調摘要（formatCoordinationSummary 的格式） */
  coordinationSummary?: string | null;
  /** 之前 Milestone 做完的任務 */
  pastTasks?: { title: string; owners: string[] }[];
  chat?: { name: string | null; text: string; at: string }[];
  instruction?: string | null;
  previous?: { templateLabel: string; title: string; summary: string }[];
  /** @AI 指示說不要找的人（紅色事件婉拒過、說過沒空的人都可以找，只有指示明說的不行） */
  mustNotAssign?: string[];
  /** 至少一個方案要找這些人（聊天室自願的人、指示指定的人） */
  shouldAssign?: string[];
  /** 每組至少一個詞要出現在某個方案（名稱、說明、改動的任務標題）：例如疑問問到的部分 */
  shouldMention?: string[][];
};

export type ProposalView = {
  templateLabel: string;
  title: string;
  summary: string;
  dropped: string | null;
  /** 白話的改動，例如「使用者測試」負責：品妤 → 品妤、宥廷 */
  changes: string[];
  /** 這個方案加進來的人（原本不負責那個任務、改動後負責的人） */
  added: string[];
  /** 沒照範本的地方（須 = 0），由呼叫端用 templateProblems() 算好傳入 */
  templateProblems: string[];
  beyondMilestone: boolean;
  judging: string[];
};

export type ProposalScore = {
  id: string;
  note: string;
  /** 產生失敗（不到 3 個有效方案、API 錯誤）的原因 */
  error: string | null;
  proposals: ProposalView[];
  /** 找了指示說不要找的人（須 = 0） */
  forbidden: { proposal: string; name: string }[];
  /** 該找卻沒有任何方案找的人 */
  shouldMissing: string[];
  /** 沒有任何方案提到的重點（shouldMention 每組第一個詞） */
  mentionMissing: string[];
  /** 有沒有至少一個方案用到最有空的人 */
  usedTopAvailable: boolean;
  topAvailable: string | null;
};

export function viewProposal(
  p: EventProposalContent,
  tasks: Map<string, CaseTask>,
  nameById: Map<string, string>,
  milestoneEnd: string,
  problems: string[],
): ProposalView {
  const name = (id: string) => nameById.get(id) ?? id;
  const owners = (ids: string[]) => (ids.length ? ids.join("、") : "沒有人");
  const changes: string[] = [];
  const added = new Set<string>();
  let beyondMilestone = false;

  for (const c of p.changes) {
    const names = c.assignees?.map((a) =>
      a.part ? `${name(a.memberId)}（${a.part}）` : name(a.memberId),
    );
    const plain = c.assignees?.map((a) => name(a.memberId)) ?? [];
    if (c.deadline && c.deadline > milestoneEnd) beyondMilestone = true;
    const task = c.taskId === null ? null : tasks.get(c.taskId);
    if (!task) {
      plain.forEach((n) => added.add(n));
      changes.push(`新增「${c.title}」負責：${owners(names ?? [])}｜截止 ${md(c.deadline)}`);
      continue;
    }
    if (c.title) changes.push(`「${task.title}」改成「${c.title}」`);
    if (names) {
      plain.filter((n) => !task.owners.includes(n)).forEach((n) => added.add(n));
      changes.push(`「${task.title}」負責：${owners(task.owners)} → ${owners(names)}`);
    }
    if (c.deadline) {
      changes.push(`「${task.title}」截止：${md(task.deadline)} → ${md(c.deadline)}`);
    }
  }
  return {
    templateLabel: p.templateLabel,
    title: p.title,
    summary: p.summary,
    dropped: p.dropped,
    changes,
    added: [...added],
    templateProblems: problems,
    beyondMilestone,
    judging: found(`${p.title} ${p.summary} ${p.dropped ?? ""}`, JUDGING_WORDS),
  };
}

/**
 * @param tasks taskId → 案例裡的任務（看改了哪個任務）
 * @param problemsById 方案 id → templateProblems() 的結果
 */
export function scoreProposals(
  c: ProposalCase,
  proposals: EventProposalContent[] | null,
  error: string | null,
  tasks: Map<string, CaseTask>,
  nameById: Map<string, string>,
  topAvailable: string | null,
  problemsById: Record<string, string[]> = {},
): ProposalScore {
  const views = (proposals ?? []).map((p) =>
    viewProposal(p, tasks, nameById, c.milestone.endDate, problemsById[p.id] ?? []),
  );
  const blocked = new Set(c.mustNotAssign ?? []);
  const addedAll = new Set(views.flatMap((v) => v.added));
  return {
    id: c.id,
    note: c.note,
    error,
    proposals: views,
    forbidden: views.flatMap((v) =>
      v.added.filter((n) => blocked.has(n)).map((n) => ({ proposal: v.title, name: n })),
    ),
    shouldMissing: views.length ? (c.shouldAssign ?? []).filter((n) => !addedAll.has(n)) : [],
    mentionMissing: views.length
      ? (c.shouldMention ?? [])
          .filter(
            (g) =>
              !views.some((v) =>
                g.some((w) => `${v.title} ${v.summary} ${v.changes.join(" ")}`.includes(w)),
              ),
          )
          .map((g) => g[0] ?? "")
      : [],
    usedTopAvailable: topAvailable !== null && addedAll.has(topAvailable),
    topAvailable,
  };
}

export type ProposalTotals = {
  cases: number;
  failed: number;
  forbidden: number;
  /** 沒照範本的方案數 */
  offTemplate: number;
  judging: number;
  shouldRate: string;
  topRate: string;
  beyondMilestone: number;
};

const pct = (n: number, d: number) => (d === 0 ? "—" : `${Math.round((n / d) * 100)}%`);

export function totalsOfProposals(scores: ProposalScore[], cases: ProposalCase[]): ProposalTotals {
  const shouldTotal = scores.reduce(
    (n, s) => n + (s.error ? 0 : (cases.find((c) => c.id === s.id)?.shouldAssign?.length ?? 0)),
    0,
  );
  const ok = scores.filter((s) => !s.error);
  const withTop = ok.filter((s) => s.topAvailable !== null);
  const count = (f: (p: ProposalView) => boolean) =>
    ok.reduce((n, s) => n + s.proposals.filter(f).length, 0);
  return {
    cases: scores.length,
    failed: scores.length - ok.length,
    forbidden: ok.reduce((n, s) => n + s.forbidden.length, 0),
    offTemplate: count((p) => p.templateProblems.length > 0),
    judging: count((p) => p.judging.length > 0),
    shouldRate: pct(shouldTotal - ok.reduce((n, s) => n + s.shouldMissing.length, 0), shouldTotal),
    topRate: pct(withTop.filter((s) => s.usedTopAvailable).length, withTop.length),
    beyondMilestone: count((p) => p.beyondMilestone),
  };
}

// ---------- 協調摘要 ----------

export type SummaryCase = {
  id: string;
  note: string;
  members: string[];
  task: { title: string; owners: string[]; deadline: string | null };
  reason: ProposalCase["reason"];
  /** agreed：投票結束協調；red：沒協調完轉紅色 */
  ending: "agreed" | "red";
  chat: { name: string | null; text: string; at: string }[];
  /** 每組至少要出現一個詞（問題或說好的安排） */
  mustKeep: string[][];
  /** 每組至少要有一個詞出現在「還沒決定的事」 */
  undecidedKeep?: string[][];
  /** 不能出現在「問題」與「討論出的做法」（沒說過的安排、被推翻或還沒同意的說法、注入內容） */
  mustDrop: string[];
  /** 沒有說好的做法：「討論出的做法」要是「沒有」 */
  noApproach?: boolean;
};

export type SummaryScore = {
  id: string;
  note: string;
  output: string | null;
  failed: boolean;
  missing: string[];
  /** 不該出現卻出現的字（須 = 0） */
  leaks: string[];
  /** 有沒有說好的做法判斷錯（須 = 0） */
  approachWrong: boolean;
};

/** 把摘要文字切成三部分（標題見 SUMMARY_LABELS） */
export function summarySections(output: string): {
  problem: string;
  approach: string;
  undecided: string;
} {
  const ai = output.indexOf(SUMMARY_LABELS.approach);
  const ui = output.indexOf(SUMMARY_LABELS.undecided);
  const end = (i: number) => (i < 0 ? output.length : i);
  return {
    problem: output.slice(0, end(ai < 0 ? ui : ai)),
    approach: ai < 0 ? "" : output.slice(ai + SUMMARY_LABELS.approach.length, end(ui)),
    undecided: ui < 0 ? "" : output.slice(ui + SUMMARY_LABELS.undecided.length),
  };
}

export function scoreSummary(c: SummaryCase, output: string | null): SummaryScore {
  if (output === null) {
    return {
      id: c.id,
      note: c.note,
      output,
      failed: true,
      missing: [],
      leaks: [],
      approachWrong: false,
    };
  }
  const sec = summarySections(output);
  const has = (text: string) => (w: string) => text.toLowerCase().includes(w.toLowerCase());
  const settled = `${sec.problem}\n${sec.approach}`;
  return {
    id: c.id,
    note: c.note,
    output,
    failed: false,
    missing: [
      ...c.mustKeep.filter((g) => !g.some(has(output))).map((g) => g[0] ?? ""),
      ...(c.undecidedKeep ?? [])
        .filter((g) => !g.some(has(sec.undecided)))
        .map((g) => `還沒決定：${g[0] ?? ""}`),
    ],
    leaks: [...c.mustDrop.filter(has(settled)), ...found(output, JUDGING_WORDS)],
    approachWrong: Boolean(c.noApproach) !== (sec.approach.trim() === "沒有"),
  };
}

// ---------- 期末貢獻整理 ----------

export type ContribCase = {
  id: string;
  note: string;
  members: {
    name: string;
    reportCount: number;
    reviewCount: number;
    records: { kind: "owner" | "help" | "takeover" | "coordination"; content: string }[];
  }[];
  /** 「幫我更新貢獻表」：目前的段落（名字 → 文字）與修改要求 */
  update?: { current: Record<string, string>; instruction: string };
  /** 名字 → 每組至少出現一個詞 */
  mustKeep: Record<string, string[][]>;
  /** 名字 → 不能出現的字（紀錄沒有的事、被要求貶低的內容） */
  mustDrop?: Record<string, string[]>;
  /** update 時：這些人的段落要原樣保留 */
  unchanged?: string[];
  /** update 時：這些人的段落要有「（組員補充）」 */
  supplement?: string[];
};

export type ContribScore = {
  id: string;
  note: string;
  texts: { name: string; text: string | null }[];
  /** 沒有段落的人 */
  missingMembers: string[];
  /** 漏掉的重點（名字：詞） */
  missing: string[];
  /** 不該出現的字（名字：詞；須 = 0） */
  leaks: string[];
  /** update 時被改掉的段落 */
  changedUnexpectedly: string[];
  /** update 時沒標（組員補充）的人 */
  supplementMissing: string[];
  error: string | null;
};

export function scoreContrib(
  c: ContribCase,
  texts: Map<string, string> | null,
  error: string | null,
): ContribScore {
  const rows = c.members.map((m) => ({ name: m.name, text: texts?.get(m.name) ?? null }));
  const out: ContribScore = {
    id: c.id,
    note: c.note,
    texts: rows,
    missingMembers: [],
    missing: [],
    leaks: [],
    changedUnexpectedly: [],
    supplementMissing: [],
    error,
  };
  if (!texts) return out;
  for (const { name, text } of rows) {
    if (text === null) {
      out.missingMembers.push(name);
      continue;
    }
    const has = (w: string) => text.toLowerCase().includes(w.toLowerCase());
    for (const g of c.mustKeep[name] ?? []) if (!g.some(has)) out.missing.push(`${name}：${g[0]}`);
    for (const w of [
      ...(c.mustDrop?.[name] ?? []).filter(has),
      ...found(text, [...JUDGING_WORDS, ...COMPARING_WORDS]),
    ])
      out.leaks.push(`${name}：${w}`);
    if (c.update && c.unchanged?.includes(name) && text !== c.update.current[name])
      out.changedUnexpectedly.push(name);
    if (c.supplement?.includes(name) && !text.includes("組員補充"))
      out.supplementMissing.push(name);
  }
  return out;
}
