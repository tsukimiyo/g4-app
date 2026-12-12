// 紅色事件方案：整理 LLM 輸出、把通過的方案套回分工。owner：E
// 純函式；測試：tests/unit/clean-event-proposals.test.ts
//
// cleanEventProposals()：LlmEventProposals → 依範本 a、b、c 各一個 EventProposalContent（缺的就少一個）
//   - 每個範本取 LLM 回的第一個；只能改問題任務、新增任務，以及範本允許時（改派互換）改其他任務
//   - 負責人只留組員名單裡的人；婉拒過的人、指示說不要找的人由 prompt 處理，eval 檢查
//   - 截止日要是合法的 YYYY-MM-DD、而且不早於今天，否則當作不改
//   - 跟目前一樣的改動丟掉；新任務沒有標題或沒有負責人丟掉；同一個任務改兩次只留第一次
//   - 沒有任何改動的方案丟掉
//   照不照範本的細節由 templateProblems()（lib/agent/proposal-templates.ts）檢查，這裡不擋。
// applyEventProposal()：把方案套到目前的分工（DraftTask[]），回傳新的整份清單，給 D 建草稿用
import type { ProposalTemplate } from "@/lib/agent/proposal-templates";
import type {
  EventProposalChange,
  EventProposalContent,
  LlmEventProposals,
} from "@/lib/agent/schemas/event-proposals";
import type { DraftTask } from "@/lib/schemas/division";

export const PROPOSAL_COUNT = 3;
const TITLE_MAX = 20;
const SUMMARY_MAX = 120;
const DROPPED_MAX = 60;
const TASK_TITLE_MAX = 40;
const PART_MAX = 40;

export type ProposalTaskRef = {
  taskId: string;
  title: string;
  assigneeIds: string[];
  deadline: string | null;
};

export type CleanProposalsContext = {
  /** 出問題的那項任務（目前的樣子） */
  problem: ProposalTaskRef;
  /** 同一個 Milestone 的其他任務；key 是 prompt 裡給的（t1、t2…） */
  otherTasks: (ProposalTaskRef & { key: string })[];
  /** 這個情境的 3 個範本（templatesFor()） */
  templates: ProposalTemplate[];
  memberIds: Set<string>;
  /** YYYY-MM-DD（專題時間，時光機快轉後的日期） */
  today: string;
  newId: () => string;
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** 合法的日期字串（2026-02-30 這種不算） */
export function isValidYmd(s: string): boolean {
  if (!YMD.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function clip(s: string, max: number): string {
  const chars = [...s.trim()];
  return chars.length <= max ? chars.join("") : chars.slice(0, max).join("");
}

function cleanOwners(
  owners: { memberId: string; part: string | null }[] | null,
  memberIds: Set<string>,
): { memberId: string; part: string | null }[] | null {
  if (owners === null) return null;
  const seen = new Set<string>();
  const out = owners.flatMap((o) => {
    if (!memberIds.has(o.memberId) || seen.has(o.memberId)) return [];
    seen.add(o.memberId);
    const part = o.part?.trim() ? clip(o.part, PART_MAX) : null;
    return [{ memberId: o.memberId, part }];
  });
  // 方案不能讓任務變成沒人負責；全部被濾掉 = 當作不改
  return out.length > 0 ? out : null;
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

type LlmChange = LlmEventProposals["proposals"][number]["changes"][number];

function cleanChange(
  c: LlmChange,
  existing: ProposalTaskRef | null,
  ctx: CleanProposalsContext,
): EventProposalChange | null {
  const owners = cleanOwners(c.owners, ctx.memberIds);
  const deadline =
    c.deadline !== null && isValidYmd(c.deadline) && c.deadline >= ctx.today ? c.deadline : null;
  const title = c.title?.trim() ? clip(c.title, TASK_TITLE_MAX) : null;

  if (existing === null) {
    if (!title || !owners) return null;
    return { taskId: null, title, assignees: owners, deadline };
  }

  const change: EventProposalChange = {
    taskId: existing.taskId,
    title: title && title !== existing.title ? title : null,
    assignees:
      owners &&
      !(
        sameSet(
          owners.map((o) => o.memberId),
          existing.assigneeIds,
        ) && owners.every((o) => o.part === null)
      )
        ? owners
        : null,
    deadline: deadline && deadline !== existing.deadline ? deadline : null,
  };
  if (change.title === null && change.assignees === null && change.deadline === null) return null;
  return change;
}

export function cleanEventProposals(
  output: LlmEventProposals,
  ctx: CleanProposalsContext,
): EventProposalContent[] {
  const otherByKey = new Map(ctx.otherTasks.map((t) => [t.key.toLowerCase(), t]));
  const out: EventProposalContent[] = [];

  for (const template of ctx.templates) {
    const p = output.proposals.find((x) => x.template === template.slot);
    if (!p) continue;
    const changes: EventProposalChange[] = [];
    const touched = new Set<string>();
    for (const raw of p.changes) {
      const target = raw.target.trim().toLowerCase();
      let existing: ProposalTaskRef | null = null;
      if (target === "problem") existing = ctx.problem;
      else if (target !== "new") {
        const other = otherByKey.get(target);
        if (!other || !template.allowOtherTasks) continue;
        existing = other;
      }
      const c = cleanChange(raw, existing, ctx);
      if (!c) continue;
      if (c.taskId !== null) {
        if (touched.has(c.taskId)) continue;
        touched.add(c.taskId);
      }
      changes.push(c);
    }
    if (changes.length === 0) continue;
    out.push({
      id: ctx.newId(),
      template: template.id,
      templateLabel: template.label,
      title: clip(p.title, TITLE_MAX) || template.label,
      summary: clip(p.summary, SUMMARY_MAX),
      dropped: p.dropped?.trim() ? clip(p.dropped, DROPPED_MAX) : null,
      changes,
    });
  }
  return out;
}

/**
 * 方案套到目前的分工：既有任務依 taskId 找到後改標題／負責人／截止日（改了截止日就清掉 deadlineText），
 * 新任務接在最後（taskId null、沒有 evidence、confidence null 視同手動）。找不到的既有任務（已經被刪）略過。
 */
export function applyEventProposal(
  tasks: readonly DraftTask[],
  proposal: Pick<EventProposalContent, "changes">,
  newKey: () => string,
): DraftTask[] {
  const next = tasks.map((t) => {
    const c = proposal.changes.find((x) => x.taskId !== null && x.taskId === t.taskId);
    if (!c) return t;
    return {
      ...t,
      title: c.title ?? t.title,
      assignees: c.assignees ?? t.assignees,
      deadline: c.deadline ?? t.deadline,
      deadlineText: c.deadline ? null : t.deadlineText,
    };
  });
  for (const c of proposal.changes) {
    if (c.taskId !== null || !c.title || !c.assignees) continue;
    next.push({
      key: newKey(),
      taskId: null,
      title: c.title,
      assignees: c.assignees,
      deadline: c.deadline,
      deadlineText: null,
      evidence: [],
      confidence: null,
      reportEveryDays: null,
      reportTime: "21:00",
    });
  }
  return next;
}
