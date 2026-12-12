// 事件頁的純函式：狀態文字、倒數、誰能按哪個按鈕、AI 方案的顯示文字。owner：B（spec-changes #44）
import type { Week3EventDetail } from "@/lib/schemas/week3-events";

type Event = Week3EventDetail["event"];
const MINUTE_MS = 60_000;

export function isOpen(event: Event, now: number): boolean {
  return (
    event.status !== "resolved" &&
    event.status !== "emailed" &&
    event.expiresAt !== null &&
    Date.parse(event.expiresAt) > now
  );
}

/** 標題：求助 or 需要協調 */
export function eventTitle(event: Event): string {
  return event.type === "help" ? "求助" : "需要協調";
}

/** 狀態那一行（isTest：測試專題只模擬寄信） */
export function statusText(event: Event, isTest: boolean): string {
  if (event.status === "emailed") {
    return isTest ? "已通知助教（測試專題：只是模擬，沒有真的寄信）" : "已寄信通知助教";
  }
  if (event.status === "resolved") return "已解決";
  if (event.severity === "red") return "全組投票選一個方案";
  return event.coordinatorId ? "協調中" : "等一位組員出面協調";
}

/** 倒數：「還剩 5 小時 12 分」；已經到期 = null */
export function countdown(expiresAt: string | null, now: number): string | null {
  if (!expiresAt) return null;
  const left = Date.parse(expiresAt) - now;
  if (!(left > 0)) return null;
  const minutes = Math.ceil(left / MINUTE_MS);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `還剩 ${h} 小時 ${m} 分` : `還剩 ${m} 分`;
}

/** 事件聊天室顯示的名稱：「需要協調：更新流程圖」 */
export function eventChannelName(type: Event["type"], taskTitle: string | null): string {
  const kind = type === "help" ? "求助" : "需要協調";
  return taskTitle ? `${kind}：${taskTitle}` : kind;
}

/** 倒數結束後會發生什麼 */
export function deadlineLabel(event: Pick<Event, "severity">): string {
  return event.severity === "red" ? "沒選出方案就寄信通知助教" : "沒協調完就轉成紅色事件";
}

export type EventPermissions = {
  claim: boolean;
  startEnd: boolean;
  voteEnd: boolean;
  voteProposal: boolean;
};

export function permissions(detail: Week3EventDetail, myId: string, now: number): EventPermissions {
  const { event } = detail;
  const open = isOpen(event, now);
  const orange = open && event.severity === "orange";
  return {
    // 全組都可以按，包括當事人（D 12/10 決策，lib/rules/event-rules.ts）
    claim: orange && event.coordinatorId === null,
    startEnd: orange && event.coordinatorId === myId && event.endVoteStartedAt === null,
    voteEnd: orange && detail.endVote !== null && !detail.endVote.passed,
    voteProposal:
      open &&
      event.severity === "red" &&
      event.adoptedProposalId === null &&
      event.aiProposals.length > 0,
  };
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * 方案卡的文字。欄位照 E 的 EventProposalContent（lib/agent/schemas/event-proposals.ts）：
 * templateLabel「加共同負責」、title、summary、dropped（縮小範圍時拿掉的部分）。
 * 實際怎麼改任務（changes）會在採用後的分工草稿看到，卡片上不列。
 */
export function proposalText(
  proposal: { id: string } & Record<string, unknown>,
  index: number,
): { label: string | null; title: string; body: string | null; points: string[] } {
  const dropped = text(proposal.dropped);
  return {
    label: text(proposal.templateLabel),
    title: text(proposal.title) ?? `方案 ${index + 1}`,
    body: text(proposal.summary),
    points: dropped ? [`這次不做：${dropped}`] : [],
  };
}
