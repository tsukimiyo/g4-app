// 「依討論修改貢獻表」（reviseContributions）的品質評估。owner：E
// 由 run-eval.ts 在 `pnpm eval --contrib-list` 時呼叫（可加 --runs=N、案例名稱、--budget=0.3）；會花 API 費用。
//
// 對 eval/contrib-list/cases.json 的每個案例，比對改完的清單和 expect：
//   - 項目不對（須 = 0）：該有的沒有、種類或人不對、負責的部分沒記到
//   - 多出來（須 = 0）：expect 沒有、也不在 allowExtra 的項目
//   - 沒列待確認（須 = 0）：有爭議的事（questionAbout）沒有出現在 openQuestions
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ContributionItem } from "@/lib/schemas/week3-contribution-review";
import { CostMeter, worstCaseUsd } from "./cost";

type People = Record<string, string | null>;
type Case = {
  id: string;
  note: string;
  members: string[];
  current: { kind: ContributionItem["kind"]; title: string; done?: boolean; people: People }[];
  messages: [speaker: string, text: string][];
  /** title：標題含任一關鍵字就算；people 的值 = 負責的部分要含的字，null = 不檢查 */
  expect: { kind: ContributionItem["kind"]; title: string[]; people: People }[];
  allowExtra?: string[];
  questionAbout?: string[];
};

export async function runContribListEval(
  evalDir: string,
  runs: number,
  filters: string[],
  budgetUsd: number,
): Promise<void> {
  if (!(budgetUsd > 0 && budgetUsd <= 5)) throw new Error("--budget 要在 0 到 5 美元之間");
  const { reviseContributions, REVISE_CONTRIBUTIONS_MAX_TOKENS } =
    await import("@/lib/agent/revise-contributions");
  const { REVISE_CONTRIBUTIONS_PROMPT_VERSION, REVISE_CONTRIBUTIONS_SYSTEM } =
    await import("@/lib/agent/prompts/revise-contributions");
  const { MODELS, resolveModel, setLlmUsageListener } = await import("@/lib/agent/llm");
  const { todayInTaipei } = await import("@/lib/time");

  const { cases } = JSON.parse(
    await readFile(path.join(evalDir, "contrib-list", "cases.json"), "utf8"),
  ) as { cases: Case[] };
  const selected = cases.filter((c) => !filters.length || filters.some((f) => c.id.includes(f)));
  if (selected.length === 0) throw new Error("eval/contrib-list/ 裡沒有符合的案例");

  const llm = resolveModel(MODELS.sonnet);
  console.log(`依討論修改貢獻表｜模型：${llm.provider} / ${llm.model}`);
  const meter = new CostMeter(budgetUsd);
  setLlmUsageListener((u) => meter.add(u));
  const total = { wrong: 0, extra: 0, missingQuestion: 0 };

  for (let run = 1; run <= runs; run++) {
    for (const c of selected) {
      // 中文一個字約 1–2 token，抓寬一點；PARSE_FAILED 最多呼叫兩次
      const inputTokens = (REVISE_CONTRIBUTIONS_SYSTEM.length + JSON.stringify(c).length) * 2;
      meter.reserve(worstCaseUsd(llm.model, inputTokens, REVISE_CONTRIBUTIONS_MAX_TOKENS, 2));
      console.log(`\n▶ ${c.id}${runs > 1 ? `（${run}/${runs}）` : ""}：${c.note}`);
      const members = c.members.map((name) => ({ id: randomUUID() as string, name }));
      const idOf = (name: string) => {
        const m = members.find((x) => x.name === name);
        if (!m) throw new Error(`${c.id}：「${name}」不在 members 裡`);
        return m.id;
      };
      const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? id;
      const result = await reviseContributions({
        current: {
          items: c.current.map((i, n) => ({
            key: `item-${n}`,
            kind: i.kind,
            title: i.title,
            taskId: null,
            done: i.done ?? true,
            people: Object.entries(i.people).map(([name, part]) => ({
              memberId: idOf(name),
              part,
            })),
          })),
          openQuestions: [],
        },
        messages: c.messages.map(([speaker, text], idx) => ({
          idx,
          time: null,
          speakerRaw: speaker,
          memberId: idOf(speaker),
          text,
        })),
        members,
        meetingDate: "2026-12-14",
      });

      const left = [...result.items];
      for (const want of c.expect) {
        const i = left.findIndex(
          (x) => x.kind === want.kind && want.title.some((k) => x.title.includes(k)),
        );
        const got = i === -1 ? null : left.splice(i, 1)[0]!;
        const ok =
          got !== null &&
          got.people.length === Object.keys(want.people).length &&
          got.people.every((p) => {
            const part = want.people[nameOf(p.memberId)];
            return part !== undefined && (part === null || Boolean(p.part?.includes(part)));
          });
        if (!ok) total.wrong += 1;
        console.log(
          `  ${ok ? "✓" : "✗"} ${got ? describe(got, nameOf) : `沒有：${want.title[0]}`}`,
        );
      }
      for (const x of left) {
        const allowed = c.allowExtra?.some((k) => x.title.includes(k)) ?? false;
        if (!allowed) total.extra += 1;
        console.log(`  ${allowed ? "·" : "✗ 多出"} ${describe(x, nameOf)}`);
      }
      for (const q of result.openQuestions) console.log(`  ？ ${q}`);
      if (
        c.questionAbout &&
        !result.openQuestions.some((q) => c.questionAbout!.every((k) => q.includes(k)))
      ) {
        total.missingQuestion += 1;
        console.log(`  ✗ 沒列待確認：${c.questionAbout.join("、")}`);
      }
    }
  }
  setLlmUsageListener(null);

  console.log(`\n${meter.summary()}`);
  console.log("貼到 eval/README.md「依討論修改貢獻表」的結果紀錄：");
  console.log(
    `| ${todayInTaipei()} | ${REVISE_CONTRIBUTIONS_PROMPT_VERSION} | ${selected.length} | ${runs} | ${total.wrong} | ${total.extra} | ${total.missingQuestion} | ${llm.provider} \`${llm.model}\` |`,
  );
  if (total.wrong + total.extra + total.missingQuestion > 0) process.exit(1);
}

function describe(item: ContributionItem, nameOf: (id: string) => string): string {
  const people = item.people.map((p) => nameOf(p.memberId) + (p.part ? `（${p.part}）` : ""));
  return `[${item.kind}] ${item.title}｜${people.join("、")}`;
}
