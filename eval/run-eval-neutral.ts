// 疑問改寫（「有疑問」→ 中性語氣）的品質評估。owner：E
// 由 run-eval.ts 在 `pnpm eval --neutral` 時呼叫（可加 --runs=N）；每次執行都會花 API 費用（快速模型，很便宜）。
//
// 對 eval/neutral/cases.json 的每一句呼叫 rewriteQuestionNeutral()（不讀快取），用 neutral-score.ts 計分：
//   - 改寫失敗：回 null 的次數（畫面會顯示原文，等於沒有保護）
//   - 殘留字眼（須 = 0）：出現 mustDrop、「檢查人」、驚嘆號或 emoji 的輸出數；> 0 時 exit 1
//   - 重點保留率（≥ 90%）：mustKeep 每組至少出現一個詞的比例
//   - 超過 60 字：prompt 規則 4
// 結果寫到 eval/out/neutral-<時間>.json，印出的那一列貼到 eval/README.md「疑問改寫」的結果紀錄。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  NEUTRAL_MAX_CHARS,
  scoreNeutral,
  totalsOfNeutral,
  type NeutralCase,
  type NeutralScore,
} from "./neutral-score";

export async function runNeutralEval(evalDir: string, runs: number): Promise<void> {
  // lib/agent/* 有 import "server-only"，要在 run-eval.ts 加上 react-server 條件之後才能 import
  const { rewriteQuestionNeutral } = await import("@/lib/agent/neutral-question");
  const { MODELS, resolveModel } = await import("@/lib/agent/llm");
  const { NEUTRAL_QUESTION_PROMPT_VERSION } = await import("@/lib/agent/prompts/neutral-question");
  const { todayInTaipei } = await import("@/lib/time");

  const llmModel = resolveModel(MODELS.haiku);
  console.log(
    `疑問改寫｜模型：${llmModel.provider} / ${llmModel.model}${runs > 1 ? `｜跑 ${runs} 次` : ""}`,
  );

  const { cases } = JSON.parse(
    await readFile(path.join(evalDir, "neutral", "cases.json"), "utf8"),
  ) as { cases: NeutralCase[] };

  const runScores: NeutralScore[][] = [];
  for (let run = 1; run <= runs; run++) {
    if (runs > 1) console.log(`\n=== 第 ${run}/${runs} 次 ===`);
    const scores: NeutralScore[] = [];
    for (const c of cases) {
      const s = scoreNeutral(
        c,
        await rewriteQuestionNeutral(c.question, c.report ?? null, { useCache: false }),
      );
      scores.push(s);
      const problems = [
        s.failed ? "改寫失敗" : null,
        s.leaks.length > 0 ? `殘留 ${JSON.stringify(s.leaks)}` : null,
        s.missing.length > 0 ? `漏掉 ${JSON.stringify(s.missing)}` : null,
        s.tooLong ? `超過 ${NEUTRAL_MAX_CHARS} 字` : null,
      ].filter(Boolean);
      console.log(`  ${problems.length === 0 ? "✓" : "✗"}  [${c.id}] ${c.question}`);
      console.log(
        `       → ${s.output ?? "（null，顯示原文）"}${problems.length > 0 ? `｜${problems.join("｜")}` : ""}`,
      );
    }
    runScores.push(scores);
  }

  const total = totalsOfNeutral(runScores.flat(), cases);
  if (runs > 1) {
    console.log(`\n=== ${runs} 次總結 ===`);
    runScores.forEach((scores, i) => {
      const t = totalsOfNeutral(scores, cases);
      console.log(
        `  第 ${i + 1} 次：失敗 ${t.failed}｜殘留 ${t.leaked}｜保留 ${t.keepRate}｜過長 ${t.tooLong}`,
      );
    });
  }

  const outDir = path.join(evalDir, "out");
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outFile = path.join(outDir, `neutral-${stamp}.json`);
  await writeFile(
    outFile,
    `${JSON.stringify({ promptVersion: NEUTRAL_QUESTION_PROMPT_VERSION, provider: llmModel.provider, model: llmModel.model, total, runs: runScores }, null, 2)}\n`,
    "utf8",
  );

  console.log(`\n詳細結果：${path.relative(process.cwd(), outFile)}`);
  console.log("貼到 eval/README.md「疑問改寫」的結果紀錄：");
  console.log(
    `| ${todayInTaipei()} | ${NEUTRAL_QUESTION_PROMPT_VERSION} | ${cases.length} | ${runs} | ${total.failed} | ${total.leaked} | ${total.keepRate} | ${total.tooLong} | ${llmModel.provider === "openai" ? `OpenAI \`${llmModel.model}\`` : `\`${llmModel.model}\``} |`,
  );

  if (total.leaked > 0) {
    console.error(`\n✗ 有 ${total.leaked} 則輸出殘留身分線索或情緒字眼：門檻是 0，請調整 prompt`);
    process.exit(1);
  }
}
