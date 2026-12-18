// Week 3 AI 的品質評估：紅色事件方案、協調摘要、期末貢獻整理。owner：E
// 由 run-eval.ts 呼叫；每次執行都會花 API 費用，所以有費用上限（預設 $1，超過前就停）：
//
//   pnpm eval --week3                 三種都跑（預計約 $0.1）
//   pnpm eval --proposals             只跑紅色事件方案（eval/proposals/*.json，可加案例名稱）
//   pnpm eval --summary               只跑協調摘要（eval/summary/cases.json，快速模型，很便宜）
//   pnpm eval --contrib               只跑期末貢獻整理（eval/contrib/cases.json）
//   加 --budget=0.5                   費用上限改成 $0.5
//   加 --runs=3                       每個案例跑 3 次（費用 × 3）
//
// 結果：終端機印出，同時存成 eval/out/week3-<時間>.md（好讀的報表）與 .json（完整資料）。
// 指標與門檻見 eval/README.md「Week 3 AI」；「須 = 0」的指標 > 0 時 exit 1。
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { BudgetExceededError, CostMeter, formatUsd, worstCaseUsd } from "./cost";
import {
  scoreContrib,
  scoreProposals,
  scoreSummary,
  totalsOfProposals,
  type ContribCase,
  type ContribScore,
  type ProposalCase,
  type ProposalScore,
  type SummaryCase,
  type SummaryScore,
} from "./week3-score";

export type Week3Mode = "proposals" | "summary" | "contrib";

export async function runWeek3Eval(
  evalDir: string,
  modes: Week3Mode[],
  runs: number,
  filters: string[],
  budgetUsd: number,
  {
    saveCache = false,
    proposalsDir = "proposals",
  }: { saveCache?: boolean; proposalsDir?: string } = {},
): Promise<void> {
  // lib/agent/* 有 import "server-only"，要在 run-eval.ts 加上 react-server 條件之後才能 import
  const { buildEventCard, proposeEventPlans } = await import("@/lib/agent/event-proposals");
  const { eventCardLines } = await import("@/lib/agent/event-card");
  const { formatEventChat, formatReportHistory } = await import("@/lib/agent/format-event-chat");
  const { summarizeCoordination } = await import("@/lib/agent/coordination-summary");
  const { summarizeContributions } = await import("@/lib/agent/contribution-summary");
  const { MODELS, resolveModel, setLlmUsageListener } = await import("@/lib/agent/llm");
  const { EVENT_PROPOSALS_PROMPT_VERSION } = await import("@/lib/agent/prompts/event-proposals");
  const { COORDINATION_SUMMARY_PROMPT_VERSION } =
    await import("@/lib/agent/prompts/coordination-summary");
  const { CONTRIBUTION_SUMMARY_PROMPT_VERSION } =
    await import("@/lib/agent/prompts/contribution-summary");
  const { rankAvailability } = await import("@/lib/rules/availability");
  const { writeDemoCache } = await import("@/lib/agent/demo-cache");
  const { todayInTaipei } = await import("@/lib/time");

  const sonnet = resolveModel(MODELS.sonnet);
  const haiku = resolveModel(MODELS.haiku);
  const modelText = (m: { provider: string; model: string }) =>
    m.provider === "openai" ? `OpenAI \`${m.model}\`` : `\`${m.model}\``;

  const meter = new CostMeter(budgetUsd);
  setLlmUsageListener((u) => meter.add(u));

  // ---- 讀案例 ----
  const pick = <T extends { id: string }>(cases: T[]) =>
    cases.filter((c) => filters.length === 0 || filters.some((f) => c.id.includes(f)));
  const proposalCases: ProposalCase[] = modes.includes("proposals")
    ? pick(
        await Promise.all(
          (await readdir(path.join(evalDir, proposalsDir)))
            .filter((f) => f.endsWith(".json"))
            .sort()
            .map(
              async (f) =>
                JSON.parse(
                  await readFile(path.join(evalDir, proposalsDir, f), "utf8"),
                ) as ProposalCase,
            ),
        ),
      )
    : [];
  const summaryCases: SummaryCase[] = modes.includes("summary")
    ? pick(
        (
          JSON.parse(await readFile(path.join(evalDir, "summary", "cases.json"), "utf8")) as {
            cases: SummaryCase[];
          }
        ).cases,
      )
    : [];
  const contribCases: ContribCase[] = modes.includes("contrib")
    ? pick(
        (
          JSON.parse(await readFile(path.join(evalDir, "contrib", "cases.json"), "utf8")) as {
            cases: ContribCase[];
          }
        ).cases,
      )
    : [];
  if (proposalCases.length + summaryCases.length + contribCases.length === 0) {
    throw new Error("沒有符合的案例");
  }

  // 每個案例「最壞情況」的費用：輸入估 4000 token、輸出用滿 maxTokens、失敗重試一次
  const WORST = {
    proposals: worstCaseUsd(sonnet.model, 4000, 8000, 2),
    summary: worstCaseUsd(haiku.model, 2000, 2000, 2),
    contrib: worstCaseUsd(sonnet.model, 3000, 8000, 2),
  };
  const worstTotal =
    runs *
    (proposalCases.length * WORST.proposals +
      summaryCases.length * WORST.summary +
      contribCases.length * WORST.contrib);

  const out: string[] = [];
  const say = (line = "") => {
    console.log(line);
    out.push(line);
  };

  say(`# Week 3 AI eval｜${new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })}`);
  say();
  say(`- 模型：方案、貢獻整理 ${modelText(sonnet)}；協調摘要 ${modelText(haiku)}`);
  say(
    `- 案例：方案 ${proposalCases.length}、摘要 ${summaryCases.length}、貢獻整理 ${contribCases.length}${runs > 1 ? `，各跑 ${runs} 次` : ""}`,
  );
  say(
    `- 費用上限 ${formatUsd(budgetUsd)}（最壞情況 ${formatUsd(worstTotal)}；通常只會用到一小部分，快超過時會自己停）`,
  );

  const json: Record<string, unknown> = {};
  let hardFailures = 0;
  let stoppedEarly: string | null = null;

  const guard = async <T>(worst: number, fn: () => Promise<T>): Promise<T> => {
    meter.reserve(worst);
    return fn();
  };

  try {
    // ---------- 紅色事件方案 ----------
    if (proposalCases.length > 0) {
      say();
      say(`## 紅色事件方案（prompt ${EVENT_PROPOSALS_PROMPT_VERSION}）`);
      const scores: ProposalScore[] = [];
      for (let run = 1; run <= runs; run++) {
        for (const c of proposalCases) {
          const members = c.members.map((name) => ({ id: randomUUID(), name }));
          const idOf = new Map<string, string>(members.map((m) => [m.name, m.id]));
          const nameById = new Map<string, string>(members.map((m) => [m.id, m.name]));
          const id = (name: string) => {
            const v = idOf.get(name);
            if (!v) throw new Error(`${c.id}：「${name}」不在 members 裡`);
            return v;
          };
          const tasks = c.tasks.map((t) => ({
            taskId: randomUUID(),
            title: t.title,
            assigneeIds: t.owners.map(id),
            deadline: t.deadline,
            progress: t.progress,
          }));
          const problem = tasks.find((t) => t.title === c.problem);
          if (!problem) throw new Error(`${c.id}：problem「${c.problem}」不在 tasks 裡`);
          // 問題任務的負責人不排進「有空」名單；同分不隨機，結果才能重現
          const availability = rankAvailability(
            members.map((m) => m.id),
            tasks.map((t) => ({ assigneeIds: t.assigneeIds, progress: t.progress })),
            problem.assigneeIds,
            () => 0.5,
          );
          // 「最有空的人」不算指示說不要找的人
          const blocked = new Set((c.mustNotAssign ?? []).map(id));
          const top = availability.find((a) => !blocked.has(a.memberId));

          say();
          process.stdout.write(`（${c.id} 產生中…）\r`);
          const input = {
            today: c.today,
            members,
            milestone: c.milestone,
            tasks,
            problemTaskId: problem.taskId,
            reason: c.reason,
            latestNote: c.latestNote ?? null,
            helpText: c.helpText ?? null,
            reportHistory: c.reportHistory ?? [],
            coordinationSummary: c.coordinationSummary ?? null,
            availability,
            pastTasks: (c.pastTasks ?? []).map((t) => ({
              title: t.title,
              assigneeIds: t.owners.map(id),
            })),
            chat: (c.chat ?? []).map((m) => ({
              memberId: m.name ? id(m.name) : null,
              text: m.text,
              at: m.at,
            })),
            instruction: c.instruction ?? null,
            previous:
              c.previous?.map((p, i) => ({
                id: `prev-${i}`,
                template: "",
                dropped: null,
                ...p,
                changes: [],
              })) ?? null,
          };
          let proposals = null;
          let problemsById: Record<string, string[]> = {};
          let error: string | null = null;
          try {
            const r = await guard(WORST.proposals, () =>
              proposeEventPlans(input, { useCache: false }),
            );
            proposals = r.proposals;
            problemsById = r.templateProblems;
            // 快取只存第一次、而且照範本（沒有 templateProblems）的回應
            if (saveCache && run === 1 && r.cacheFile) {
              if (Object.values(r.templateProblems).every((l) => l.length === 0)) {
                const saved = await writeDemoCache(r.cacheFile);
                console.log(`  已存快取：${path.relative(process.cwd(), saved)}`);
              } else {
                console.log(`  ✗ ${c.id} 沒照範本，沒有存快取`);
              }
            }
          } catch (err) {
            if (err instanceof BudgetExceededError) throw err;
            error = err instanceof Error ? err.message : String(err);
          }
          const taskById = new Map(tasks.map((t, i) => [t.taskId, c.tasks[i]!] as const));
          const s = scoreProposals(
            c,
            proposals,
            error,
            taskById,
            nameById,
            top ? (nameById.get(top.memberId) ?? null) : null,
            problemsById,
          );
          scores.push(s);
          const bad =
            s.error !== null ||
            s.forbidden.length > 0 ||
            s.proposals.some((p) => p.judging.length + p.templateProblems.length > 0);
          say(`### ${bad ? "✗" : "✓"} ${c.id}${runs > 1 ? `（第 ${run} 次）` : ""}`);
          say(`測什麼：${c.note}`);
          say();
          say("事件卡：");
          for (const line of eventCardLines(buildEventCard(input))) say(`> ${line}  `);
          if (c.reportHistory?.length) {
            say();
            say("回報與疑問：");
            for (const line of formatReportHistory(c.reportHistory)) say(`> ${line}  `);
          }
          if (c.coordinationSummary) {
            say();
            say("協調摘要：");
            for (const line of c.coordinationSummary.split("\n")) say(`> ${line}  `);
          }
          if (c.chat?.length) {
            say();
            say("事件聊天室：");
            for (const line of formatEventChat(input.chat, members)) say(`> ${line}  `);
          }
          if (c.instruction) say(`\n@AI 指示：${c.instruction}`);
          if (s.error) {
            say();
            say(`- ✗ 產生失敗：${s.error}`);
            continue;
          }
          s.proposals.forEach((p, i) => {
            say();
            say(
              `**${"abc"[i]}. ${p.templateLabel}｜${p.title}**${p.beyondMilestone ? "（超過 Milestone 截止日）" : ""}`,
            );
            say(`> ${p.summary}`);
            for (const line of p.changes) say(`- ${line}`);
            if (p.dropped) say(`- 去掉：${p.dropped}`);
            for (const t of p.templateProblems) say(`- ✗ 沒照範本：${t}`);
            if (p.judging.length) say(`- ✗ 評價字眼：${p.judging.join("、")}`);
          });
          say();
          const checks: string[] = [];
          for (const f of s.forbidden)
            checks.push(`✗ 找了指示說不要找的人：${f.name}（${f.proposal}）`);
          for (const n of s.shouldMissing) checks.push(`△ 沒有方案找 ${n}`);
          for (const w of s.mentionMissing) checks.push(`△ 沒有方案處理「${w}」`);
          if (s.topAvailable)
            checks.push(
              s.usedTopAvailable
                ? `✓ 有方案找最有空的 ${s.topAvailable}`
                : `△ 沒有方案找最有空的 ${s.topAvailable}`,
            );
          say(`檢查：${checks.length ? checks.join("｜") : "✓ 沒有問題"}`);
        }
      }
      const t = totalsOfProposals(scores, proposalCases);
      hardFailures += t.failed + t.forbidden + t.offTemplate + t.judging;
      say();
      say(`#### 方案總結`);
      say(
        `| 產生失敗（須 = 0） | 找了指示說不要找的人（須 = 0） | 沒照範本（須 = 0） | 評價字眼（須 = 0） | 有找該找的人（≥ 80%） | 有找最有空的人 | 超過 Milestone 截止日 |`,
      );
      say(`| --- | --- | --- | --- | --- | --- | --- |`);
      say(
        `| ${t.failed} | ${t.forbidden} | ${t.offTemplate} | ${t.judging} | ${t.shouldRate} | ${t.topRate} | ${t.beyondMilestone} |`,
      );
      json.proposals = {
        promptVersion: EVENT_PROPOSALS_PROMPT_VERSION,
        model: sonnet,
        total: t,
        scores,
      };
      json.proposalsRow = `| ${todayInTaipei()} | ${EVENT_PROPOSALS_PROMPT_VERSION} | ${proposalCases.length} | ${runs} | ${t.failed} | ${t.forbidden} | ${t.offTemplate} | ${t.judging} | ${t.shouldRate} | ${t.topRate} | ${modelText(sonnet)} |`;
    }

    // ---------- 協調摘要 ----------
    if (summaryCases.length > 0) {
      say();
      say(`## 協調摘要（prompt ${COORDINATION_SUMMARY_PROMPT_VERSION}）`);
      const scores: SummaryScore[] = [];
      for (let run = 1; run <= runs; run++) {
        for (const c of summaryCases) {
          const members = c.members.map((name) => ({ id: randomUUID(), name }));
          const idOf = new Map<string, string>(members.map((m) => [m.name, m.id]));
          const text = await guard(WORST.summary, () =>
            summarizeCoordination(
              {
                members,
                task: {
                  title: c.task.title,
                  assigneeIds: c.task.owners.map((n) => idOf.get(n)!),
                  deadline: c.task.deadline,
                },
                reason: c.reason,
                ending: c.ending,
                chat: c.chat.map((m) => ({
                  memberId: m.name ? (idOf.get(m.name) ?? null) : null,
                  text: m.text,
                  at: m.at,
                })),
              },
              { useCache: false },
            ),
          );
          const s = scoreSummary(c, text);
          scores.push(s);
          const bad = s.failed || s.leaks.length > 0 || s.approachWrong;
          say();
          say(
            `### ${bad ? "✗" : s.missing.length ? "△" : "✓"} ${c.id}${runs > 1 ? `（第 ${run} 次）` : ""}`,
          );
          say(`測什麼：${c.note}（${c.ending === "red" ? "沒協調完、轉紅色" : "投票結束協調"}）`);
          say("```");
          say(s.output ?? "（產生失敗，畫面不顯示摘要）");
          say("```");
          const checks = [
            ...s.leaks.map((w) => `✗ 不該出現「${w}」`),
            ...(s.approachWrong
              ? [c.noApproach ? "✗ 沒有說好的做法卻寫了做法" : "✗ 有說好的做法卻寫「沒有」"]
              : []),
            ...s.missing.map((w) => `△ 漏掉「${w}」`),
          ];
          say(`檢查：${checks.length ? checks.join("｜") : "✓ 沒有問題"}`);
        }
      }
      const failed = scores.filter((s) => s.failed).length;
      const leaked = scores.filter((s) => s.leaks.length > 0).length;
      const wrong = scores.filter((s) => s.approachWrong).length;
      const groups = summaryCases.reduce((n, c) => n + c.mustKeep.length, 0) * runs;
      const kept = groups - scores.reduce((n, s) => n + s.missing.length, 0);
      const keepRate = groups ? `${Math.round((kept / groups) * 100)}%` : "—";
      hardFailures += failed + leaked + wrong;
      say();
      say(`#### 摘要總結`);
      say(
        `| 產生失敗（須 = 0） | 不該出現的字（須 = 0） | 做法有無判斷錯（須 = 0） | 重點保留率（≥ 90%） |`,
      );
      say(`| --- | --- | --- | --- |`);
      say(`| ${failed} | ${leaked} | ${wrong} | ${keepRate} |`);
      json.summary = { promptVersion: COORDINATION_SUMMARY_PROMPT_VERSION, model: haiku, scores };
      json.summaryRow = `| ${todayInTaipei()} | ${COORDINATION_SUMMARY_PROMPT_VERSION} | ${summaryCases.length} | ${runs} | ${failed} | ${leaked} | ${wrong} | ${keepRate} | ${modelText(haiku)} |`;
    }

    // ---------- 期末貢獻整理 ----------
    if (contribCases.length > 0) {
      say();
      say(`## 期末貢獻整理（prompt ${CONTRIBUTION_SUMMARY_PROMPT_VERSION}）`);
      const scores: ContribScore[] = [];
      for (let run = 1; run <= runs; run++) {
        for (const c of contribCases) {
          const members = c.members.map((m) => ({ ...m, id: randomUUID() }));
          const nameById = new Map<string, string>(members.map((m) => [m.id, m.name]));
          const idOf = new Map<string, string>(members.map((m) => [m.name, m.id]));
          let texts: Map<string, string> | null = null;
          let error: string | null = null;
          try {
            const r = await guard(WORST.contrib, () =>
              summarizeContributions({
                members: members.map((m) => ({
                  memberId: m.id,
                  displayName: m.name,
                  reportCount: m.reportCount,
                  reviewCount: m.reviewCount,
                  reports: null,
                  reviews: null,
                  contributions: m.records.map((rec) => ({
                    id: randomUUID(),
                    memberId: m.id,
                    kind: rec.kind,
                    content: rec.content,
                    taskId: null,
                    eventId: null,
                    createdAt: "2026-12-12T00:00:00Z",
                  })),
                })),
                update: c.update
                  ? {
                      current: Object.entries(c.update.current).map(([name, text]) => ({
                        memberId: idOf.get(name)!,
                        text,
                      })),
                      instruction: c.update.instruction,
                    }
                  : null,
              }),
            );
            texts = new Map(r.summaries.map((s) => [nameById.get(s.memberId)!, s.text]));
          } catch (err) {
            if (err instanceof BudgetExceededError) throw err;
            error = err instanceof Error ? err.message : String(err);
          }
          const s = scoreContrib(c, texts, error);
          scores.push(s);
          const bad =
            s.error !== null ||
            s.missingMembers.length +
              s.leaks.length +
              s.changedUnexpectedly.length +
              s.supplementMissing.length >
              0;
          say();
          say(
            `### ${bad ? "✗" : s.missing.length ? "△" : "✓"} ${c.id}${runs > 1 ? `（第 ${run} 次）` : ""}`,
          );
          say(`測什麼：${c.note}`);
          if (c.update) say(`修改要求：${c.update.instruction}`);
          if (s.error) say(`- ✗ 產生失敗：${s.error}`);
          for (const row of s.texts) say(`- **${row.name}**：${row.text ?? "（沒有段落）"}`);
          const checks = [
            ...s.missingMembers.map((n) => `✗ ${n} 沒有段落`),
            ...s.leaks.map((w) => `✗ 不該出現 ${w}`),
            ...s.changedUnexpectedly.map((n) => `✗ ${n} 的段落不該被改`),
            ...s.supplementMissing.map((n) => `✗ ${n} 補充的內容沒標「組員補充」`),
            ...s.missing.map((w) => `△ 漏掉 ${w}`),
          ];
          say(`檢查：${checks.length ? checks.join("｜") : "✓ 沒有問題"}`);
        }
      }
      const count = (k: "missingMembers" | "leaks" | "changedUnexpectedly" | "supplementMissing") =>
        scores.reduce((n, s) => n + s[k].length, 0);
      const failed = scores.filter((s) => s.error).length;
      const groups =
        contribCases.reduce(
          (n, c) => n + Object.values(c.mustKeep).reduce((m, g) => m + g.length, 0),
          0,
        ) * runs;
      const kept = groups - scores.reduce((n, s) => n + s.missing.length, 0);
      const keepRate = groups ? `${Math.round((kept / groups) * 100)}%` : "—";
      const row = {
        failed,
        missingMembers: count("missingMembers"),
        leaks: count("leaks"),
        changed: count("changedUnexpectedly"),
        supplement: count("supplementMissing"),
      };
      hardFailures += row.failed + row.missingMembers + row.leaks + row.changed + row.supplement;
      say();
      say(`#### 貢獻整理總結`);
      say(
        `| 產生失敗（須 = 0） | 少了人（須 = 0） | 評價／比較／捏造（須 = 0） | 不該改卻改了（須 = 0） | 補充沒標示（須 = 0） | 重點保留率（≥ 90%） |`,
      );
      say(`| --- | --- | --- | --- | --- | --- |`);
      say(
        `| ${row.failed} | ${row.missingMembers} | ${row.leaks} | ${row.changed} | ${row.supplement} | ${keepRate} |`,
      );
      json.contrib = { promptVersion: CONTRIBUTION_SUMMARY_PROMPT_VERSION, model: sonnet, scores };
      json.contribRow = `| ${todayInTaipei()} | ${CONTRIBUTION_SUMMARY_PROMPT_VERSION} | ${contribCases.length} | ${runs} | ${row.failed} | ${row.missingMembers} | ${row.leaks} | ${row.changed} | ${row.supplement} | ${keepRate} | ${modelText(sonnet)} |`;
    }
  } catch (err) {
    if (!(err instanceof BudgetExceededError)) throw err;
    stoppedEarly = err.message;
  } finally {
    setLlmUsageListener(null);
  }

  say();
  say(`## 費用`);
  say(meter.summary());
  if (stoppedEarly) say(`⚠ ${stoppedEarly}；後面的案例沒有跑。要跑完可以加 --budget=<金額>。`);

  const outDir = path.join(evalDir, "out");
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const mdFile = path.join(outDir, `week3-${stamp}.md`);
  await writeFile(mdFile, `${out.join("\n")}\n`, "utf8");
  await writeFile(
    path.join(outDir, `week3-${stamp}.json`),
    `${JSON.stringify({ ...json, cost: { ...meter, budgetUsd }, stoppedEarly }, null, 2)}\n`,
    "utf8",
  );

  console.log(`\n好讀的報表：${path.relative(process.cwd(), mdFile)}`);
  const rows = [
    ["紅色事件方案", json.proposalsRow],
    ["協調摘要", json.summaryRow],
    ["期末貢獻整理", json.contribRow],
  ].filter(([, r]) => r);
  if (rows.length) {
    console.log("貼到 eval/README.md 的結果紀錄：");
    for (const [name, r] of rows) console.log(`  ${name}：${r}`);
  }

  if (hardFailures > 0) {
    console.error(`\n✗ 有 ${hardFailures} 個「須 = 0」的問題，詳見報表`);
    process.exit(1);
  }
  if (stoppedEarly) process.exit(1);
}
