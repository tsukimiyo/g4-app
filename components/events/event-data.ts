// 事件頁的讀寫：讀走 C 的事件 API，任務名稱與組員用 Supabase 讀（RLS：組員才讀得到）。owner：B
// Mock 模式：假事件存在瀏覽器記憶體，重新整理就還原。網址 ?mock=red 看紅色事件與方案投票。
import { loadPeople, type ChatPeople } from "@/components/chat/chat-data";
import { getJson, postJson } from "@/lib/api-client";
import { MOCK_MODE, mockMembers } from "@/lib/mock-mode";
import { majorityNeeded } from "@/lib/rules/event-rules";
import { id as idSchema } from "@/lib/schemas/common";
import { Week3EventDetail, type EventAction } from "@/lib/schemas/week3-events";
import { createClient } from "@/lib/supabase/client";
import { todayInTaipei } from "@/lib/time";
import { mockClosedEvents, mockEventChannel, mockMe } from "@/lib/mock-week2";
import type { z } from "zod";
import { changedTaskIds, type CurrentTask } from "./proposal-changes";

export type EventPage = {
  detail: Week3EventDetail;
  people: ChatPeople;
  task: { title: string; milestoneId: string | null } | null;
  /** AI 方案會動到的任務目前的內容（方案卡比對「原本」用） */
  currentTasks: CurrentTask[];
};
type Action = z.infer<typeof EventAction>;

const base = (pid: string, eid: string) =>
  `/api/projects/${encodeURIComponent(pid)}/events/${encodeURIComponent(eid)}`;

export async function loadEvent(pid: string, eid: string, mock?: string): Promise<EventPage> {
  if (MOCK_MODE) return mockLoad(eid, mock);
  if (!idSchema.safeParse(pid).success || !idSchema.safeParse(eid).success) {
    throw new Error("找不到這個事件");
  }
  const [body, people] = await Promise.all([getJson<unknown>(base(pid, eid)), loadPeople(pid)]);
  const detail = Week3EventDetail.parse(body);
  const ids = [...new Set([detail.event.taskId, ...changedTaskIds(detail.event.aiProposals)])];
  const { data: rows, error } = await createClient()
    .from("tasks")
    .select("id, title, deadline, milestone_id, task_assignees(member_id, part)")
    .in("id", ids);
  // 讀不到就不能假裝「沒有變動」，讓組員看著不完整的方案投票
  if (error) throw new Error("讀取任務失敗，請重新整理");
  const data = rows.find((t) => t.id === detail.event.taskId);
  return {
    detail,
    people,
    task: data ? { title: data.title, milestoneId: data.milestone_id } : null,
    currentTasks: rows.map((t) => ({
      id: t.id,
      title: t.title,
      deadline: t.deadline,
      assignees: t.task_assignees.map((a) => ({ memberId: a.member_id, part: a.part })),
    })),
  };
}

export async function actOnEvent(
  pid: string,
  eid: string,
  action: Action,
): Promise<Week3EventDetail> {
  if (MOCK_MODE) return mockAct(eid, action);
  return Week3EventDetail.parse(await postJson<unknown>(base(pid, eid), action));
}

// ---- Mock ----

const HOUR = 3_600_000;
const store = new Map<string, Week3EventDetail>();

function mockDetail(eid: string, red: boolean): Week3EventDetail {
  const now = Date.now();
  const [pinyu, bohan, shihan] = mockMembers;
  const started = new Date(now - (red ? 30 : 5) * HOUR).toISOString();
  const redAt = red ? new Date(now - 4 * HOUR).toISOString() : null;
  return {
    event: {
      id: eid,
      projectId: "demo",
      taskId: "mock-task",
      type: "coordination",
      reason: red
        ? "截止日已過，任務還沒完工，24 小時內沒有協調完"
        : "第二位檢查的組員對回報仍有疑問",
      involvedMemberIds: [pinyu!.id],
      coordinatorId: red ? bohan!.id : null,
      status: "open",
      severity: red ? "red" : "orange",
      startedAt: started,
      redAt,
      resolvedAt: null,
      emailedAt: null,
      expiresAt: new Date(Date.parse(redAt ?? started) + 24 * HOUR).toISOString(),
      endVoteStartedBy: null,
      endVoteStartedAt: null,
      aiSummary: red
        ? "品妤的流程圖卡在使用者測試的結果還沒整理；柏翰願意接手一部分，但需要原始紀錄。"
        : null,
      aiProposals: red
        ? [
            {
              id: "p1",
              templateLabel: "加共同負責",
              title: "柏翰接手使用者測試整理",
              summary: "品妤先交出原始紀錄，柏翰整理成表格；流程圖仍由品妤完成，截止日延後 1 天。",
              changes: [
                {
                  taskId: "mock-task",
                  title: null,
                  assignees: [
                    { memberId: pinyu!.id, part: "流程圖" },
                    { memberId: bohan!.id, part: "整理測試結果" },
                  ],
                  deadline: mockDay(1),
                },
              ],
            },
            {
              id: "p2",
              templateLabel: "拆成兩個任務",
              title: "詩涵接手整理測試結果",
              summary: "「整理測試結果」給詩涵，「更新流程圖」留給品妤，兩邊各自回報。",
              changes: [
                {
                  taskId: null,
                  title: "整理測試結果",
                  assignees: [{ memberId: shihan!.id, part: null }],
                  deadline: mockDay(0),
                },
                { taskId: "mock-task", title: null, assignees: null, deadline: mockDay(1) },
              ],
            },
            {
              id: "p3",
              templateLabel: "縮小範圍",
              title: "這次只更新主要流程",
              summary: "這次只更新主要流程，次要流程放到下一個 Milestone。",
              dropped: "次要流程",
              changes: [
                { taskId: "mock-task", title: "更新主要流程圖", assignees: null, deadline: null },
              ],
            },
          ]
        : [],
      proposalVersion: red ? 1 : 0,
      adoptedProposalId: null,
      adoptedDraftId: null,
      adoptedAt: null,
    },
    channelId: null,
    memberCount: mockMembers.length,
    needed: majorityNeeded(mockMembers.length),
    endVote: null,
    proposalVote: {
      counts: red ? { p1: 1, p2: 0, p3: 0 } : {},
      needed: majorityNeeded(mockMembers.length),
      adoptedId: null,
    },
    myEndVote: null,
    myProposalVote: null,
    canSubmit: false,
  };
}

const MOCK_TASK_TITLE = "更新流程圖";
const mockDay = (days: number) => todayInTaipei(new Date(Date.now() + days * 24 * HOUR));

function channelEvent(d: Week3EventDetail) {
  const e = d.event;
  return {
    id: e.id,
    type: e.type,
    taskTitle: MOCK_TASK_TITLE,
    reason: e.reason,
    severity: e.severity,
    expiresAt: e.expiresAt,
  };
}

function mockLoad(eid: string, mock?: string): EventPage {
  const variant = mock === "red" || mock === "vote" ? mock : "orange";
  const key = `${eid}:${variant}`;
  if (!store.has(key)) {
    const d = mockDetail(eid, mock === "red");
    if (variant === "vote") {
      // ?mock=vote：柏翰已經在協調、發起結束投票，自己還沒投
      const bohan = mockMembers[1]!;
      d.event.coordinatorId = bohan.id;
      d.event.status = "coordinating";
      d.event.endVoteStartedBy = bohan.id;
      d.event.endVoteStartedAt = new Date().toISOString();
      d.endVote = { yes: 1, no: 0, passed: false, needed: d.needed };
    }
    if (d.event.severity === "red") d.channelId = mockEventChannel(channelEvent(d));
    store.set(key, d);
  }
  current = key;
  return {
    detail: structuredClone(store.get(key)!),
    people: { me: mockMe, members: mockMembers },
    task: { title: MOCK_TASK_TITLE, milestoneId: null },
    currentTasks: [
      {
        id: "mock-task",
        title: MOCK_TASK_TITLE,
        deadline: mockDay(0),
        assignees: [{ memberId: mockMembers[0]!.id, part: null }],
      },
    ],
  };
}

let current = "";

function mockAct(_eid: string, action: Action): Week3EventDetail {
  const d = store.get(current);
  if (!d) throw new Error("找不到事件");
  const e = d.event;
  const now = new Date().toISOString();
  if (action.action === "claim") {
    e.coordinatorId = mockMe.id;
    e.status = "coordinating";
    // 正式版由 C 的 week3_event_channel 開；Mock 照樣開一個新的「協調事件」聊天室
    d.channelId = mockEventChannel(channelEvent(d));
  } else if (action.action === "start_end" || action.action === "vote_end") {
    if (action.action === "start_end") {
      e.endVoteStartedBy = mockMe.id;
      e.endVoteStartedAt = now;
      d.endVote = { yes: 0, no: 0, passed: false, needed: d.needed };
    }
    const choice = action.action === "vote_end" ? action.choice : "yes";
    const ev = d.endVote!;
    if (d.myEndVote) ev[d.myEndVote] -= 1;
    ev[choice] += 1;
    d.myEndVote = choice;
    // 示意：發起時其他組員還在想；之後按「同意」就當作其他人也同意，讓畫面走得到「協調結束」
    if (action.action === "vote_end" && choice === "yes") ev.yes = Math.max(ev.yes, ev.needed);
    if (ev.yes >= ev.needed) {
      ev.passed = true;
      e.status = "resolved";
      e.resolvedAt = now;
      mockClosedEvents.add(e.id);
    }
  } else {
    const counts = d.proposalVote.counts;
    if (d.myProposalVote) counts[d.myProposalVote] = (counts[d.myProposalVote] ?? 1) - 1;
    counts[action.choice] = (counts[action.choice] ?? 0) + 1;
    d.myProposalVote = action.choice;
    const adopted = Object.keys(counts).find((k) => counts[k]! >= d.proposalVote.needed) ?? null;
    if (adopted) {
      d.proposalVote.adoptedId = adopted;
      e.adoptedProposalId = adopted;
      e.adoptedAt = now;
    }
  }
  return structuredClone(d);
}
