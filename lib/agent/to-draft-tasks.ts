// LLM 輸出 → DraftTask[] 的轉換與過濾。owner：E
// 純函式，請在 tests/unit/to-draft-tasks.test.ts 補上單元測試。
import type { LlmDivisionOutput } from "@/lib/agent/schemas/extract-division";
import { ymd } from "@/lib/schemas/common";
import type { Assignee, DraftTask } from "@/lib/schemas/division";

export type ToDraftTasksContext = {
  memberIds: Set<string>;
  messageCount: number; // 有效的 evidence 範圍是 0..messageCount-1
  newKey: () => string; // 通常傳 nanoid
};

/** 與 lib/schemas/division.ts 的長度上限一致；超過的話 PATCH／submit 會驗證失敗 */
const TITLE_MAX = 40;
const PART_MAX = 40;

/**
 * 規則（見 implementation-plan「LLM 的輸入與輸出」）：
 * - owners 裡 memberId 不在名單的 → 移除該 owner
 * - evidence 移除不存在的編號；移除後為空 → 整個任務丟掉
 * - deadline 不是 YYYY-MM-DD → 改成 null，保留 deadlineText
 * - 補上 key；taskId = null；reportEveryDays = null；reportTime = "21:00"
 * 另外為了讓結果一定通過 DraftTask schema：
 * - title 去頭尾空白、超過 40 字截斷；空白標題 → 丟掉任務
 * - 同一位 owner 重複出現只留第一個；part 空白 → null、超過 40 字截斷
 * - evidence 去重並排序
 */
export function toDraftTasks(output: LlmDivisionOutput, ctx: ToDraftTasksContext): DraftTask[] {
  const tasks: DraftTask[] = [];

  for (const t of output.tasks) {
    const title = t.title.trim().slice(0, TITLE_MAX);
    if (!title) continue;

    const evidence = [...new Set(t.evidence)]
      .filter((i) => Number.isInteger(i) && i >= 0 && i < ctx.messageCount)
      .sort((a, b) => a - b);
    if (evidence.length === 0) continue;

    const assignees: Assignee[] = [];
    for (const o of t.owners) {
      if (!ctx.memberIds.has(o.memberId)) continue;
      if (assignees.some((a) => a.memberId === o.memberId)) continue;
      const part = o.part?.trim().slice(0, PART_MAX) || null;
      assignees.push({ memberId: o.memberId, part });
    }

    tasks.push({
      key: ctx.newKey(),
      taskId: null,
      title,
      assignees,
      deadline: isValidYmd(t.deadline) ? t.deadline : null,
      deadlineText: t.deadlineText?.trim() || null,
      evidence,
      confidence: t.confidence,
      reportEveryDays: null,
      reportTime: "21:00",
    });
  }

  return tasks;
}

/** YYYY-MM-DD 而且是真的存在的日期（排除 2026-02-30 這種） */
function isValidYmd(value: string | null): value is string {
  if (value == null || !ymd.safeParse(value).success) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
