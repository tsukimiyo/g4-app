// LLM 抽取品質評估。owner：E
// 執行：pnpm eval（需要 .env.local 的 ANTHROPIC_API_KEY；每次執行都會花 API 費用）
//
//   pnpm eval                          跑 eval/gold/ 裡的全部逐字稿
//   pnpm eval script-silent-member     只跑檔名包含這段文字的
//   pnpm eval --save-cache             順便把回應存進 eval/cache-demo/（demo 備案，要 commit）
//   pnpm eval --runs=5                 每份逐字稿跑 5 次，看結果穩不穩定（費用 × 5）
//   pnpm eval --neutral                改跑「有疑問」中性改寫的評估（見 run-eval-neutral.ts，可加 --runs=N）
//   pnpm eval --revise                 改跑「依逐字稿修改現有分工」的評估（見 run-eval-revise.ts，可加 --runs=N、案例名稱）
//   pnpm eval --contrib-list           改跑「依討論修改貢獻表」的評估（見 run-eval-contrib-list.ts，費用上限 --budget=0.3）
//   pnpm eval --week3                  改跑 Week 3 AI：紅色事件方案、協調摘要、期末貢獻整理（見 run-eval-week3.ts；
//                                      也可只跑 --proposals / --summary / --contrib，費用上限 --budget=1）
//   pnpm eval --proposals-demo --save-cache
//                                      跑 eval/proposals-demo/（demo 專題的紅色事件），把方案存進 eval/cache-demo/
//
// 流程：對 eval/gold/*.json 逐一
//   1. parseTxt() → 用 gold 的 members 名字直接對應（不經過發言者對應頁）
//   2. extractDivisionDetailed()（一律呼叫 API，不讀快取）
//   3. 與 gold 比對，輸出到 eval/out/<時間>.json
//
// 指標（implementation-plan「12/1 demo 驗收」）：
//   - 亂填負責人次數：gold.owners 為 [] 的任務，LLM 卻填了人 → 必須 = 0（demo 前門檻；> 0 時 exit 1）
//   - 任務抓到率 ≥ 80%：gold 任務中，LLM 有對應任務的比例（標題含任一 keyword 視為對應）
//   - 負責人正確率 ≥ 90%：對應到的任務中，owners 集合完全相同的比例
//   - 截止日正確率 ≥ 80%：對應到的任務中，deadline 相同的比例
//   - 其他 Milestone（須 = 0）：列了 gold.outOfScope 的工作（討論明說是其他階段）；> 0 時 exit 1
//
// gold 加 "perMessageDates": true → 每句帶自己的日期，模擬聊天室匯入（見 message-dates.ts）
//
// 執行完把印出的那一列貼到 eval/README.md 的「結果紀錄」（改 prompt 的 commit 必須附）。
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DraftTask } from "@/lib/schemas/division";
import { parseTxt } from "@/lib/transcript/parse-txt";
import { withMessageDates } from "./message-dates";

// lib/agent/* 有 import "server-only"，在 Node 直接執行會丟錯；
// 加上 react-server 條件後它會解析成空模組。為了不改 package.json 的 eval 指令，這裡自己重新啟動一次。
// 因此 lib/agent/* 一律在 main() 裡動態 import（靜態 import 會在這段之前就執行）。
const CONDITION = "--conditions=react-server";
if (!process.execArgv.includes(CONDITION)) {
  const child = spawnSync(
    process.execPath,
    [...process.execArgv, CONDITION, ...process.argv.slice(1)],
    { stdio: "inherit" },
  );
  process.exit(child.status ?? 1);
}

const EVAL_DIR = path.join(process.cwd(), "eval");

type GoldTask = {
  title: string;
  keywords: string[];
  owners: string[];
  deadline: string | null;
  evidence: number[];
};
type Gold = {
  transcript: string;
  members: string[];
  finalDeadline: string;
  /** W2：有給就走 Milestone 版的 prompt（finalDeadline 應等於 endDate） */
  milestone?: { name: string; startDate: string; endDate: string };
  meetingDate?: string; // 逐字稿第一行沒寫日期時才需要
  /** 模擬聊天室匯入：每句帶自己的日期（只能用在 LINE 匯出檔） */
  perMessageDates?: boolean;
  tasks: GoldTask[];
  /** 討論中提到、但屬於其他 Milestone 的工作：不能列成任務（標題含任一 keyword 就算） */
  outOfScope?: { title: string; keywords: string[] }[];
  unassignedMembers: string[];
};

type TaskResult = {
  gold: string;
  matched: string | null;
  goldOwners: string[];
  llmOwners: string[] | null;
  goldDeadline: string | null;
  llmDeadline: string | null;
  wrongOwnerFill: boolean;
  ownerCorrect: boolean;
  deadlineCorrect: boolean;
};

type TranscriptResult = {
  transcript: string;
  goldTasks: number;
  matched: number;
  wrongOwnerFills: number;
  ownerCorrect: number;
  deadlineCorrect: number;
  tasks: TaskResult[];
  otherMilestone: { title: string; sameAs: string }[];
  extraTasks: { title: string; owners: string[]; deadline: string | null }[];
  openQuestions: string[];
};

function score(gold: Gold, llmTasks: DraftTask[], nameById: Map<string, string>) {
  const used = new Set<number>();
  const ownersOf = (t: DraftTask) => t.assignees.map((a) => nameById.get(a.memberId) ?? a.memberId);
  const sameSet = (a: string[], b: string[]) =>
    a.length === b.length && a.every((x) => b.includes(x));

  const tasks: TaskResult[] = gold.tasks.map((g) => {
    const keywords = g.keywords.map((k) => k.toLowerCase());
    const i = llmTasks.findIndex(
      (t, idx) => !used.has(idx) && keywords.some((k) => t.title.toLowerCase().includes(k)),
    );
    const t = i === -1 ? null : llmTasks[i]!;
    if (i !== -1) used.add(i);
    const llmOwners = t ? ownersOf(t) : null;
    return {
      gold: g.title,
      matched: t?.title ?? null,
      goldOwners: g.owners,
      llmOwners,
      goldDeadline: g.deadline,
      llmDeadline: t?.deadline ?? null,
      wrongOwnerFill: g.owners.length === 0 && (llmOwners?.length ?? 0) > 0,
      ownerCorrect: llmOwners != null && sameSet(g.owners, llmOwners),
      deadlineCorrect: t != null && t.deadline === g.deadline,
    };
  });

  const leftover = llmTasks.filter((_, idx) => !used.has(idx));
  const otherOf = (t: DraftTask) =>
    (gold.outOfScope ?? []).find((g) =>
      g.keywords.some((k) => t.title.toLowerCase().includes(k.toLowerCase())),
    );
  return {
    tasks,
    otherMilestone: leftover.flatMap((t) => {
      const other = otherOf(t);
      return other ? [{ title: t.title, sameAs: other.title }] : [];
    }),
    extraTasks: leftover
      .filter((t) => !otherOf(t))
      .map((t) => ({ title: t.title, owners: ownersOf(t), deadline: t.deadline })),
  };
}

const pct = (n: number, d: number) => (d === 0 ? "—" : `${Math.round((n / d) * 100)}%`);

type Totals = {
  wrongOwnerFills: number;
  otherMilestone: number;
  recall: string;
  ownerAccuracy: string;
  deadlineAccuracy: string;
};

function totalsOf(results: TranscriptResult[]): Totals {
  const sum = (
    k: "goldTasks" | "matched" | "wrongOwnerFills" | "ownerCorrect" | "deadlineCorrect",
  ) => results.reduce((s, r) => s + r[k], 0);
  return {
    wrongOwnerFills: sum("wrongOwnerFills"),
    otherMilestone: results.reduce((s, r) => s + r.otherMilestone.length, 0),
    recall: pct(sum("matched"), sum("goldTasks")),
    ownerAccuracy: pct(sum("ownerCorrect"), sum("matched")),
    deadlineAccuracy: pct(sum("deadlineCorrect"), sum("matched")),
  };
}

const MAX_RUNS = 20;

async function main() {
  const envFile = path.join(process.cwd(), ".env.local");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const args = process.argv.slice(2).filter((a) => a !== "--");
  const saveCache = args.includes("--save-cache");
  const runsArg = args.find((a) => a.startsWith("--runs="));
  const runs = runsArg ? Number(runsArg.slice("--runs=".length)) : 1;
  if (!Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS) {
    throw new Error(`--runs 要是 1–${MAX_RUNS} 的整數，例如 --runs=5`);
  }
  if (args.includes("--neutral")) {
    const { runNeutralEval } = await import("./run-eval-neutral");
    await runNeutralEval(EVAL_DIR, runs);
    return;
  }
  const filters = args.filter((a) => !a.startsWith("--"));
  if (args.includes("--revise")) {
    const { runReviseEval } = await import("./run-eval-revise");
    await runReviseEval(EVAL_DIR, runs, filters);
    return;
  }
  if (args.includes("--contrib-list")) {
    const { runContribListEval } = await import("./run-eval-contrib-list");
    const cap = args.find((a) => a.startsWith("--budget="))?.slice("--budget=".length);
    await runContribListEval(EVAL_DIR, runs, filters, Number(cap ?? 0.3));
    return;
  }
  const week3 = (["proposals", "summary", "contrib"] as const).filter(
    (m) =>
      args.includes("--week3") ||
      args.includes(`--${m}`) ||
      (m === "proposals" && args.includes("--proposals-demo")),
  );
  if (week3.length > 0) {
    const budgetArg = args.find((a) => a.startsWith("--budget="));
    const budget = budgetArg ? Number(budgetArg.slice("--budget=".length)) : 1;
    if (!(budget > 0 && budget <= 5))
      throw new Error("--budget 要是 0–5 之間的金額（美元），例如 --budget=0.5");
    const { runWeek3Eval } = await import("./run-eval-week3");
    await runWeek3Eval(EVAL_DIR, [...week3], runs, filters, budget, {
      saveCache,
      proposalsDir: args.includes("--proposals-demo") ? "proposals-demo" : "proposals",
    });
    return;
  }

  const { extractDivisionDetailed } = await import("@/lib/agent/extract-division");
  const { describeMembers, demoCacheKey, writeDemoCache } = await import("@/lib/agent/demo-cache");
  const { MODELS, resolveModel } = await import("@/lib/agent/llm");
  const llmModel = resolveModel(MODELS.sonnet);
  console.log(`模型：${llmModel.provider} / ${llmModel.model}${runs > 1 ? `｜跑 ${runs} 次` : ""}`);
  const { EXTRACT_DIVISION_PROMPT_VERSION } = await import("@/lib/agent/prompts/extract-division");

  const goldFiles = (await readdir(path.join(EVAL_DIR, "gold")))
    .filter((f) => f.endsWith(".json"))
    .filter((f) => filters.length === 0 || filters.some((x) => f.includes(x)))
    .sort();
  if (goldFiles.length === 0) throw new Error("eval/gold/ 裡沒有符合的標註檔");

  // 逐字稿只解析一次；每次執行都用同一組組員 id
  const cases = [];
  for (const file of goldFiles) {
    const gold = JSON.parse(await readFile(path.join(EVAL_DIR, "gold", file), "utf8")) as Gold;
    const text = await readFile(path.join(EVAL_DIR, "transcripts", gold.transcript), "utf8");
    const parsed = parseTxt(text);
    if (!parsed.ok) {
      throw new Error(
        `${gold.transcript} 解析失敗：第 ${parsed.error.line} 行 ${parsed.error.reason}`,
      );
    }
    const meetingDate = parsed.transcript.meetingDate ?? gold.meetingDate;
    if (!meetingDate)
      throw new Error(`${gold.transcript} 沒有討論日期：請在 gold 加上 meetingDate`);

    const members = gold.members.map((name) => ({ id: randomUUID(), name }));
    const idByName = new Map(members.map((m) => [m.name, m.id]));
    const nameById = new Map(members.map((m) => [m.id, m.name]));
    const source = gold.perMessageDates
      ? withMessageDates(text, parsed.transcript.messages, parsed.dropped)
      : parsed.transcript.messages;
    const messages = source.map((m) => ({
      ...m,
      memberId: idByName.get(m.speakerRaw) ?? null,
    }));
    cases.push({ gold, members, nameById, messages, meetingDate });
  }

  const runResults: TranscriptResult[][] = [];
  for (let run = 1; run <= runs; run++) {
    if (runs > 1) console.log(`\n=== 第 ${run}/${runs} 次 ===`);
    const results: TranscriptResult[] = [];

    for (const { gold, members, nameById, messages, meetingDate } of cases) {
      process.stdout.write(`▶ ${gold.transcript}（${messages.length} 句）… `);
      const started = Date.now();
      const result = await extractDivisionDetailed(
        {
          messages,
          members,
          finalDeadline: gold.finalDeadline,
          milestone: gold.milestone ?? null,
          meetingDate,
        },
        { useCache: false },
      );
      process.stdout.write(`${((Date.now() - started) / 1000).toFixed(1)}s\n`);

      const { tasks, extraTasks, otherMilestone } = score(gold, result.tasks, nameById);
      results.push({
        transcript: gold.transcript,
        goldTasks: tasks.length,
        matched: tasks.filter((t) => t.matched).length,
        wrongOwnerFills: tasks.filter((t) => t.wrongOwnerFill).length,
        ownerCorrect: tasks.filter((t) => t.matched && t.ownerCorrect).length,
        deadlineCorrect: tasks.filter((t) => t.matched && t.deadlineCorrect).length,
        tasks,
        otherMilestone,
        extraTasks,
        openQuestions: result.openQuestions,
      });

      for (const t of tasks) {
        const mark = t.wrongOwnerFill
          ? "✗ 亂填"
          : !t.matched
            ? "✗ 沒抓到"
            : t.ownerCorrect && t.deadlineCorrect
              ? "✓"
              : "△";
        console.log(
          `  ${mark}  ${t.gold} → ${t.matched ?? "—"}｜負責 ${JSON.stringify(t.llmOwners)}（應為 ${JSON.stringify(t.goldOwners)}）｜截止 ${t.llmDeadline}（應為 ${t.goldDeadline}）`,
        );
      }
      for (const o of otherMilestone)
        console.log(`  ✗ 其他 Milestone：${o.title}（= ${o.sameAs}）`);
      for (const t of extraTasks)
        console.log(`  ＋ 多出：${t.title}｜負責 ${JSON.stringify(t.owners)}`);
      for (const q of result.openQuestions) console.log(`  ？ ${q}`);

      // 快取只存第一次的回應
      if (saveCache && run === 1) {
        const saved = await writeDemoCache({
          key: demoCacheKey(messages, meetingDate),
          promptVersion: EXTRACT_DIVISION_PROMPT_VERSION,
          model: llmModel.model,
          createdAt: new Date().toISOString(),
          members: describeMembers(members, messages),
          output: result.output,
        });
        console.log(`  已存快取：${path.relative(process.cwd(), saved)}`);
      }
    }
    runResults.push(results);
  }

  // 多次執行：合計所有次數（= 平均），另外列出每次的結果與每項任務的穩定度
  const total = { transcripts: cases.length, runs, ...totalsOf(runResults.flat()) };
  const perRun = runResults.map(totalsOf);

  if (runs > 1) {
    console.log(`\n=== ${runs} 次總結 ===`);
    perRun.forEach((t, i) =>
      console.log(
        `  第 ${i + 1} 次：亂填 ${t.wrongOwnerFills}｜其他 Milestone ${t.otherMilestone}｜抓到 ${t.recall}｜負責 ${t.ownerAccuracy}｜截止 ${t.deadlineAccuracy}`,
      ),
    );
    console.log("\n每項任務（抓到／負責正確／截止正確，共 N 次）：");
    cases.forEach(({ gold }, ci) => {
      console.log(`  ${gold.transcript}`);
      gold.tasks.forEach((g, ti) => {
        const across = runResults.map((rs) => rs[ci]!.tasks[ti]!);
        const n = (f: (t: TaskResult) => boolean) => across.filter(f).length;
        const matched = n((t) => t.matched != null);
        const stable = matched === runs && n((t) => t.ownerCorrect && t.deadlineCorrect) === runs;
        console.log(
          `    ${stable ? "✓" : "!"} ${matched}/${runs}｜${n((t) => t.matched != null && t.ownerCorrect)}/${runs}｜${n((t) => t.matched != null && t.deadlineCorrect)}/${runs}  ${g.title}${n((t) => t.wrongOwnerFill) > 0 ? `（亂填 ${n((t) => t.wrongOwnerFill)} 次）` : ""}`,
        );
      });
    });
  }

  const outDir = path.join(EVAL_DIR, "out");
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outFile = path.join(outDir, `${stamp}.json`);
  await writeFile(
    outFile,
    `${JSON.stringify({ promptVersion: EXTRACT_DIVISION_PROMPT_VERSION, provider: llmModel.provider, model: llmModel.model, total, perRun, runs: runResults }, null, 2)}\n`,
    "utf8",
  );

  const { todayInTaipei } = await import("@/lib/time");
  console.log(`\n詳細結果：${path.relative(process.cwd(), outFile)}`);
  console.log("貼到 eval/README.md「結果紀錄」：");
  console.log(
    `| ${todayInTaipei()} | ${EXTRACT_DIVISION_PROMPT_VERSION} | ${total.transcripts} | ${total.wrongOwnerFills} | ${total.recall} | ${total.ownerAccuracy} | ${total.deadlineAccuracy} | ${total.otherMilestone} | ${runs > 1 ? `${runs} 次合計` : ""} |`,
  );

  if (total.wrongOwnerFills > 0 || total.otherMilestone > 0) {
    console.error(
      `\n✗ 亂填負責人 ${total.wrongOwnerFills} 次、其他 Milestone ${total.otherMilestone} 次：門檻都是 0，請調整 prompt`,
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
