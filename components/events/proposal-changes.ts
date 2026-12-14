// AI 方案會改哪些任務：把方案的 changes 跟目前的分工比對，給方案卡列出來。owner：B
// 純函式；測試：tests/unit/proposal-changes.test.ts
// 採用後實際套用的是 applyEventProposal()（lib/agent/clean-event-proposals.ts），這裡的略過規則跟它一致。
import { z } from "zod";
import { EventProposalChange } from "@/lib/agent/schemas/event-proposals";
import type { Assignee } from "@/lib/schemas/division";

/** 目前分工裡的任務（比對用） */
export type CurrentTask = {
  id: string;
  title: string;
  deadline: string | null;
  assignees: Assignee[];
};

export type ProposalTask = {
  key: string;
  kind: "add" | "edit";
  /** 採用後的樣子 */
  title: string;
  assignees: Assignee[];
  deadline: string | null;
  /** 原本的值，只放有變的欄位；新任務是空的 */
  before: { title?: string; assignees?: Assignee[]; deadline?: string | null };
};

const Changes = z.array(EventProposalChange);

function parseChanges(proposal: Record<string, unknown>): EventProposalChange[] {
  const parsed = Changes.safeParse(proposal.changes);
  return parsed.success ? parsed.data : [];
}

/** 方案會動到的既有任務 id（讀目前的內容用） */
export function changedTaskIds(proposals: readonly Record<string, unknown>[]): string[] {
  const ids = proposals.flatMap((p) => parseChanges(p).flatMap((c) => c.taskId ?? []));
  return [...new Set(ids)];
}

const sameOwners = (a: readonly Assignee[], b: readonly Assignee[]) => {
  const key = (list: readonly Assignee[]) =>
    list
      .map((x) => `${x.memberId}:${x.part ?? ""}`)
      .sort()
      .join("|");
  return key(a) === key(b);
};

/** 找不到的既有任務（已經刪除）、跟目前一樣的改動、不完整的新任務都不列 */
export function proposalTasks(
  proposal: Record<string, unknown>,
  current: readonly CurrentTask[],
): ProposalTask[] {
  return parseChanges(proposal).flatMap((c, i): ProposalTask[] => {
    if (c.taskId === null) {
      if (!c.title || !c.assignees) return [];
      const { title, assignees, deadline } = c;
      return [{ key: `new-${i}`, kind: "add", title, assignees, deadline, before: {} }];
    }
    const old = current.find((t) => t.id === c.taskId);
    if (!old) return [];
    const title = c.title ?? old.title;
    const assignees = c.assignees ?? old.assignees;
    const deadline = c.deadline ?? old.deadline;
    const before: ProposalTask["before"] = {};
    if (title !== old.title) before.title = old.title;
    if (!sameOwners(assignees, old.assignees)) before.assignees = old.assignees;
    if (deadline !== old.deadline) before.deadline = old.deadline;
    if (Object.keys(before).length === 0) return [];
    return [{ key: old.id, kind: "edit", title, assignees, deadline, before }];
  });
}
