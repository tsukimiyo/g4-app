// 紅色事件的方案範本：每種情境固定 3 個（a、b、c），AI 依範本填入人與截止日。owner：E
// 純函式；測試：tests/unit/proposal-templates.test.ts
//
// 範本由組內決定（12/12）：
//   有人消失或開天窗：a 加最有空的人共同負責；b 剩下的全交給最有空的一人並縮小範圍；c 拆成小塊分給兩三位相對有空的人
//   求助沒人幫：      a 加比較有空的人共同負責；b 切割工作分給其他人、本人保留一部分；c 整個改派、求助者改接另一個任務
//   回報被質疑兩次：  a 拆成有各自截止日的小任務；b 加一位共同負責；c 有爭議的剩餘部分改派給別人
// templateProblems() 檢查方案有沒有照範本（eval 計分、proposeEventPlans 不合格時重試一次）。
import type { EventSituation } from "@/lib/agent/event-card";
import type { EventProposalContent } from "@/lib/agent/schemas/event-proposals";

export type TemplateSlot = "a" | "b" | "c";

export type ProposalTemplate = {
  id: string;
  slot: TemplateSlot;
  /** 方案卡上的範本名稱 */
  label: string;
  /** 給 AI 的說明（prompt 的 <templates>） */
  rule: string;
  /** 可以改其他任務的負責人（只有「改派、求助者改接另一個任務」） */
  allowOtherTasks: boolean;
  /** 要寫出縮小範圍時去掉了什麼（dropped） */
  needsDropped: boolean;
};

const CO_OWNER = (who: string): Omit<ProposalTemplate, "id" | "slot"> => ({
  label: "加共同負責",
  rule: `把${who}加成問題任務的共同負責人，原本的負責人保留（problem 的 owners = 原本的人＋新加的人，可以用 part 寫各自負責的部分）。不新增任務。`,
  allowOtherTasks: false,
  needsDropped: false,
});

export const PROPOSAL_TEMPLATES: Record<EventSituation, ProposalTemplate[]> = {
  absent: [
    { id: "absent_co_owner", slot: "a", ...CO_OWNER("「比較有空的組員」排第一的人") },
    {
      id: "absent_handover",
      slot: "b",
      label: "交給一人並縮小範圍",
      rule: "剩下的工作全部交給「比較有空的組員」排第一的一個人（problem 的 owners 只有他，原本的人不再負責），同時縮小範圍：去掉非必要的部分，寫在 dropped，必要時改 title。不新增任務。",
      allowOtherTasks: false,
      needsDropped: true,
    },
    {
      id: "absent_split",
      slot: "c",
      label: "拆成小塊分給幾個人",
      rule: "剩下的工作拆成小塊，分給兩三位相對有空的組員（不是原本的負責人）：問題任務改成其中一塊（改 title 和 owners），其他塊用 new 新增。要拆成幾塊，依工作內容和剩餘時間決定。",
      allowOtherTasks: false,
      needsDropped: false,
    },
  ],
  help: [
    { id: "help_co_owner", slot: "a", ...CO_OWNER("比較有空的組員") },
    {
      id: "help_split",
      slot: "b",
      label: "切割工作、本人保留一部分",
      rule: "把工作切割：問題任務改成求助者自己保留的那一部分（改 title，owners 保留求助者），其他部分用 new 新增，分給其他組員。",
      allowOtherTasks: false,
      needsDropped: false,
    },
    {
      id: "help_reassign",
      slot: "c",
      label: "整個改派、求助者改接別的任務",
      rule: "原本的人不適合做這項工作：問題任務整個改派給別人（owners 不含求助者），求助者改接 <other_tasks> 裡的另一個任務（用那個任務的 key 當 target，owners 寫改動後的完整負責人，要包含求助者）。適合交換的通常是接手的人原本負責、還沒完成的任務。不新增任務。",
      allowOtherTasks: true,
      needsDropped: false,
    },
  ],
  disputed: [
    {
      id: "disputed_small_tasks",
      slot: "a",
      label: "拆成小任務",
      rule: "把問題任務拆成幾個有各自截止日的小任務，讓進度一目了然：問題任務改成第一塊（改 title、填 deadline），其他塊用 new 新增，每一塊都要有 deadline。負責人可以還是原本的人。",
      allowOtherTasks: false,
      needsDropped: false,
    },
    {
      id: "disputed_co_owner",
      slot: "b",
      ...CO_OWNER("一位組員（優先「比較有空的組員」前面的人）"),
      rule: "加一位組員共同負責，讓進度由兩人一起回報：problem 的 owners = 原本的人＋新加的一人。不新增任務。",
    },
    {
      id: "disputed_partial",
      slot: "c",
      label: "有爭議的部分改派",
      rule: "有爭議的剩餘部分改派給別人：問題任務改成原本的人已經做好、沒有爭議的部分（改 title，owners 保留原本的人），有爭議的剩餘部分用 new 新增，交給不是原本負責人的組員。",
      allowOtherTasks: false,
      needsDropped: false,
    },
  ],
};

export function templatesFor(situation: EventSituation): ProposalTemplate[] {
  return PROPOSAL_TEMPLATES[situation];
}

export type TemplateCheckContext = {
  problemTaskId: string;
  /** 問題任務原本的負責人 */
  originalOwnerIds: string[];
  /** 問題任務原本的標題、截止日 */
  problemTitle: string;
  problemDeadline: string | null;
};

/** 方案沒照範本的地方（白話，給 eval 報表看）；空陣列 = 照範本 */
export function templateProblems(
  template: ProposalTemplate,
  proposal: Pick<EventProposalContent, "changes" | "dropped">,
  ctx: TemplateCheckContext,
): string[] {
  const original = new Set(ctx.originalOwnerIds);
  const problem = proposal.changes.find((c) => c.taskId === ctx.problemTaskId);
  const newTasks = proposal.changes.filter((c) => c.taskId === null);
  const others = proposal.changes.filter(
    (c) => c.taskId !== null && c.taskId !== ctx.problemTaskId,
  );
  const ownersAfter = problem?.assignees?.map((a) => a.memberId) ?? ctx.originalOwnerIds;
  const titleChanged = Boolean(problem?.title && problem.title !== ctx.problemTitle);
  const newPeople = new Set(
    [...ownersAfter, ...newTasks.flatMap((t) => t.assignees?.map((a) => a.memberId) ?? [])].filter(
      (id) => !original.has(id),
    ),
  );

  const out: string[] = [];
  const need = (ok: boolean, msg: string) => {
    if (!ok) out.push(msg);
  };
  if (!template.allowOtherTasks) need(others.length === 0, "改了其他任務");

  switch (template.id) {
    case "absent_co_owner":
    case "help_co_owner":
    case "disputed_co_owner":
      need(
        ctx.originalOwnerIds.every((id) => ownersAfter.includes(id)),
        "原本的人沒有保留",
      );
      need(
        ownersAfter.some((id) => !original.has(id)),
        "沒有加新的共同負責人",
      );
      need(newTasks.length === 0, "不該新增任務");
      if (template.id === "disputed_co_owner")
        need(ownersAfter.filter((id) => !original.has(id)).length === 1, "應該只加一位");
      break;
    case "absent_handover":
      need(ownersAfter.length === 1 && !original.has(ownersAfter[0]!), "沒有整個交給另一個人");
      need(newTasks.length === 0, "不該新增任務");
      need(Boolean(proposal.dropped), "沒寫縮小範圍去掉了什麼");
      break;
    case "absent_split":
      need(newTasks.length >= 1, "沒有拆成小塊");
      need(
        newPeople.size >= 2 && newPeople.size <= 3,
        `分給了 ${newPeople.size} 位新的人（應該 2–3 位）`,
      );
      break;
    case "help_split":
      need(titleChanged, "問題任務沒有改成本人保留的部分");
      need(
        ctx.originalOwnerIds.some((id) => ownersAfter.includes(id)),
        "求助者沒有保留一部分",
      );
      need(
        newTasks.some((t) => t.assignees?.some((a) => !original.has(a.memberId))),
        "沒有分給其他人",
      );
      break;
    case "help_reassign":
      need(
        ownersAfter.length > 0 && ownersAfter.every((id) => !original.has(id)),
        "問題任務沒有整個改派",
      );
      need(
        others.some((c) => c.assignees?.some((a) => original.has(a.memberId))),
        "求助者沒有改接另一個任務",
      );
      need(newTasks.length === 0, "不該新增任務");
      break;
    case "disputed_small_tasks":
      need(newTasks.length >= 1, "沒有拆成小任務");
      need(titleChanged, "問題任務沒有改成其中一塊");
      need(
        Boolean(problem?.deadline ?? ctx.problemDeadline) && newTasks.every((t) => t.deadline),
        "有小任務沒有截止日",
      );
      break;
    case "disputed_partial":
      need(titleChanged, "問題任務沒有改成已完成的部分");
      need(
        ctx.originalOwnerIds.every((id) => ownersAfter.includes(id)),
        "原本的人沒有保留",
      );
      need(
        newTasks.some(
          (t) =>
            (t.assignees?.length ?? 0) > 0 && t.assignees!.every((a) => !original.has(a.memberId)),
        ),
        "有爭議的部分沒有改派給別人",
      );
      break;
  }
  return out;
}
