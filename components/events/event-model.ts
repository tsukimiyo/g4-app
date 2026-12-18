// 事件頁的純函式：狀態文字、倒數、誰能按哪個按鈕、AI 方案的顯示文字。owner：B（spec-changes #44）
import { EVENT_REASON_TEXT } from "@/lib/agent/event-card";
import type { CoordinationEvent } from "@/lib/schemas/week2-coordination";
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

/** 狀態那一行（12/13 起測試專題也真的寄信） */
export function statusText(event: Event): string {
  if (event.status === "emailed") return "已寄信通知助教";
  if (event.status === "resolved") return "已解決";
  if (event.severity === "red") return "全組投票選一個提案";
  return event.coordinatorId ? "主導協調中" : "等一位組員出面主導協調";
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

/** 事件原因：資料庫存的是代碼（report_missed…），顯示成中文；不認得的照原文 */
export function reasonText(reason: string): string {
  return (EVENT_REASON_TEXT as Record<string, string>)[reason] ?? reason;
}

/** 倒數結束後會發生什麼 */
export function deadlineLabel(event: Pick<Event, "severity">): string {
  return event.severity === "red" ? "時間內沒解決就寄信通知助教" : "沒協調完就轉為 AI 輔助協調";
}

export type TaEmailState = NonNullable<CoordinationEvent["taEmailStatus"]>;

/** 紅色事件寄信給助教的提醒文字。真的寄不出去（沒填 Email、沒有寄件設定）就照實說 */
export function taEmailWarning(state: TaEmailState, overdue: boolean, adopted = false): string {
  if (overdue) {
    const text: Record<TaEmailState, string> = {
      waiting: "已逾期，等待寄信給助教",
      sending: "正在寄信給助教",
      retry: "寄信失敗，等待重試",
      manual_review: "尚未確認寄送：需人工處理",
      no_address: "尚未寄信：還沒填助教 Email",
      not_configured: "尚未寄信：網站沒有寄件設定",
    };
    return text[state];
  }
  const text = adopted ? "分工沒送出，就會寄信給助教" : "時間內沒解決，就會寄信給助教";
  return state === "no_address" ? `${text}（還沒填 Email）` : text;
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
  // 紅色（12/13）：還沒採用方案時，任何人都可以發起「我們自己解決了」的結束投票
  const redEndable = open && event.severity === "red" && event.adoptedProposalId === null;
  return {
    // 全組都可以按，包括當事人（D 12/10 決策，lib/rules/event-rules.ts）
    claim: orange && event.coordinatorId === null,
    startEnd:
      event.endVoteStartedAt === null && ((orange && event.coordinatorId === myId) || redEndable),
    voteEnd: (orange || redEndable) && detail.endVote !== null && !detail.endVote.passed,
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
 * 實際怎麼改任務（changes）由 proposal-changes.ts 整理、ProposalChanges 列在卡片上。
 */
export function proposalText(
  proposal: { id: string } & Record<string, unknown>,
  index: number,
): { label: string | null; title: string; body: string | null; points: string[] } {
  const dropped = text(proposal.dropped);
  return {
    label: text(proposal.templateLabel),
    title: text(proposal.title) ?? `提案 ${index + 1}`,
    body: text(proposal.summary),
    points: dropped ? [`這次不做：${dropped}`] : [],
  };
}
