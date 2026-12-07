// 「依逐字稿修改現有分工」（reviseDivision）的品質評估。owner：E
// 由 run-eval.ts 在 `pnpm eval --revise` 時呼叫（可加 --runs=N、案例名稱篩選）；每次執行都會花 API 費用。
//
// 對 eval/revise/*.json 的每個案例：用 current 組出目前的草稿 → reviseDivision() → revise-score.ts 計分：
//   - 重複追加（須 = 0）：新增的任務其實是原本就有的工作（線上 bug：重試後任務重複）
//   - 亂填負責人（須 = 0）：沒有結論卻填了負責人
//   - 不該改卻改了（須 = 0）：討論沒提到改動的任務，負責人或截止日被改掉
//   - 其他 Milestone（須 = 0）：新增了案例 outOfScope 列的工作（討論明說是其他階段）
//   - 改動正確率（≥ 90%）：討論中說好的改動有套用而且正確
//   - 新增正確率（≥ 80%）：該新增的任務有抓到、負責人與截止日都對
//   - 改標題：只記錄，不算錯（標題被改寫會讓組員看不出是同一項）
// 任何一個「須 = 0」的指標 > 0 時 exit 1。結果寫到 eval/out/revise-<時間>.json，印出的那一列貼到 eval/README.md。
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DraftTask } from "@/lib/schemas/division";
import { parseTxt } from "@/lib/transcript/parse-txt";
import { withMessageDates } from "./message-dates";
import { scoreRevise, totalsOfRevise, type ReviseCase, type ReviseScore } from "./revise-score";

export async function runReviseEval(
  evalDir: string,
  runs: number,
  filters: string[],
): Promise<void> {
  // lib/agent/* 有 import "server-only"，要在 run-eval.ts 加上 react-server 條件之後才能 import
  const { reviseDivision } = await import("@/lib/agent/revise-division");
  const { MODELS, resolveModel } = await import("@/lib/agent/llm");
  const { REVISE_DIVISION_PROMPT_VERSION } = await import("@/lib/agent/prompts/revise-division");
  const { todayInTaipei } = await import("@/lib/time");

  const llmModel = resolveModel(MODELS.sonnet);
  console.log(
    `修改現有分工｜模型：${llmModel.provider} / ${llmModel.model}${runs > 1 ? `｜跑 ${runs} 次` : ""}`,
  );

  const files = (await readdir(path.join(evalDir, "revise")))
    .filter((f) => f.endsWith(".json"))
    .filter((f) => filters.length === 0 || filters.some((x) => f.includes(x)))
    .sort();
  if (files.length === 0) throw new Error("eval/revise/ 裡沒有符合的案例");

  // 逐字稿只解析一次；每次執行都用同一組組員 id 與目前草稿
  const cases = [];
  for (const file of files) {
    const c = JSON.parse(await readFile(path.join(evalDir, "revise", file), "utf8")) as ReviseCase;
    const text = await readFile(path.join(evalDir, "transcripts", c.transcript), "utf8");
    const parsed = parseTxt(text);
    if (!parsed.ok) {
      throw new Error(
        `${c.transcript} 解析失敗：第 ${parsed.error.line} 行 ${parsed.error.reason}`,
      );
    }
    const meetingDate = parsed.transcript.meetingDate ?? c.meetingDate;
    if (!meetingDate) throw new Error(`${c.id} 沒有討論日期：請在案例加上 meetingDate`);

    const members = c.members.map((name) => ({ id: randomUUID(), name }));
    const idByName = new Map(members.map((m) => [m.name, m.id]));
    const nameById = new Map(members.map((m) => [m.id, m.name]));
    const idOf = (name: string) => {
      const id = idByName.get(name);
      if (!id) throw new Error(`${c.id}：「${name}」不在 members 裡`);
      return id;
    };
    const source = c.perMessageDates
      ? withMessageDates(text, parsed.transcript.messages, parsed.dropped)
      : parsed.transcript.messages;
    const messages = source.map((m) => ({
      ...m,
      memberId: idByName.get(m.speakerRaw) ?? null,
    }));
    const currentTasks: DraftTask[] = c.current.tasks.map((t, i) => ({
      key: `current-${i + 1}`,
      taskId: null,
      title: t.title,
      assignees: t.owners.map((name) => ({ memberId: idOf(name), part: t.parts?.[name] ?? null })),
      deadline: t.deadline,
      deadlineText: t.deadlineText,
      evidence: [],
      confidence: "high",
      reportEveryDays: null,
      reportTime: "21:00",
    }));
    for (const a of c.added) a.owners.forEach(idOf);
    for (const t of c.current.tasks) t.expect?.owners.forEach(idOf);
    cases.push({ c, members, nameById, messages, meetingDate, currentTasks });
  }

  const runScores: ReviseScore[][] = [];
  for (let run = 1; run <= runs; run++) {
    if (runs > 1) console.log(`\n=== 第 ${run}/${runs} 次 ===`);
    const scores: ReviseScore[] = [];

    for (const { c, members, nameById, messages, meetingDate, currentTasks } of cases) {
      process.stdout.write(`▶ ${c.id}（${messages.length} 句、目前 ${currentTasks.length} 項）… `);
      const started = Date.now();
      const result = await reviseDivision({
        current: { tasks: currentTasks, openQuestions: c.current.openQuestions },
        messages,
        members,
        finalDeadline: c.finalDeadline,
        milestone: c.milestone ?? null,
        meetingDate,
      });
      process.stdout.write(`${((Date.now() - started) / 1000).toFixed(1)}s\n`);

      const s = scoreRevise(
        c,
        currentTasks.map((t) => t.key),
        result.tasks,
        nameById,
      );
      scores.push(s);

      for (const e of s.existing) {
        const mark = e.wrongOwnerFill
          ? "✗ 亂填"
          : e.correct
            ? "✓"
            : e.expectChange
              ? "△"
              : "✗ 不該改";
        const what = e.expectChange ? "該改" : "不變";
        console.log(
          `  ${mark}  [${what}] ${e.title}${e.titleChanged ? ` → 改標題「${e.after.title}」` : ""}｜負責 ${JSON.stringify(e.after.owners)}｜截止 ${e.after.deadline}`,
        );
      }
      for (const a of s.added) {
        const mark = a.wrongOwnerFill ? "✗ 亂填" : !a.matched ? "✗ 沒抓到" : a.correct ? "✓" : "△";
        console.log(
          `  ${mark}  [新增] ${a.gold} → ${a.matched ?? "—"}｜負責 ${JSON.stringify(a.owners)}｜截止 ${a.deadline}`,
        );
      }
      for (const o of s.optionalAdded) {
        console.log(
          `  ${o.owners.length > 0 ? "✗ 亂填" : "·"}  [可有可無] ${o.title}｜負責 ${JSON.stringify(o.owners)}`,
        );
      }
      for (const d of s.duplicates) console.log(`  ✗ 重複追加：${d.title}（= ${d.sameAs}）`);
      for (const o of s.otherMilestone)
        console.log(`  ✗ 其他 Milestone：${o.title}（= ${o.sameAs}）`);
      for (const x of s.extra)
        console.log(`  ＋ 多出：${x.title}｜負責 ${JSON.stringify(x.owners)}`);
      for (const q of result.openQuestions) console.log(`  ？ ${q}`);
    }
    runScores.push(scores);
  }

  const total = totalsOfRevise(runScores.flat());
  if (runs > 1) {
    console.log(`\n=== ${runs} 次總結 ===`);
    runScores.forEach((scores, i) => {
      const t = totalsOfRevise(scores);
      console.log(
        `  第 ${i + 1} 次：重複 ${t.duplicates}｜亂填 ${t.wrongOwnerFills}｜不該改 ${t.unexpectedChanges}｜其他 Milestone ${t.otherMilestone}｜改動 ${t.changeAccuracy}｜新增 ${t.addedAccuracy}｜改標題 ${t.titleChanges}`,
      );
    });
  }

  const outDir = path.join(evalDir, "out");
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outFile = path.join(outDir, `revise-${stamp}.json`);
  await writeFile(
    outFile,
    `${JSON.stringify({ promptVersion: REVISE_DIVISION_PROMPT_VERSION, provider: llmModel.provider, model: llmModel.model, total, runs: runScores }, null, 2)}\n`,
    "utf8",
  );

  console.log(`\n詳細結果：${path.relative(process.cwd(), outFile)}`);
  console.log("貼到 eval/README.md「修改現有分工」的結果紀錄：");
  console.log(
    `| ${todayInTaipei()} | ${REVISE_DIVISION_PROMPT_VERSION} | ${cases.length} | ${runs} | ${total.duplicates} | ${total.wrongOwnerFills} | ${total.unexpectedChanges} | ${total.otherMilestone} | ${total.changeAccuracy} | ${total.addedAccuracy} | ${total.titleChanges} | ${llmModel.provider === "openai" ? `OpenAI \`${llmModel.model}\`` : `\`${llmModel.model}\``} |`,
  );

  const failed =
    total.duplicates + total.wrongOwnerFills + total.unexpectedChanges + total.otherMilestone;
  if (failed > 0) {
    console.error(
      `\n✗ 重複追加 ${total.duplicates}、亂填負責人 ${total.wrongOwnerFills}、不該改卻改了 ${total.unexpectedChanges}、其他 Milestone ${total.otherMilestone}：門檻都是 0，請調整 prompt`,
    );
    process.exit(1);
  }
}
