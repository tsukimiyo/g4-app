// 事件卡：一個需要協調事件「是什麼事」。owner：E
// 純函式；測試：tests/unit/event-card.test.ts
//
// AI 看到的事件內容和組員在事件卡上看到的一樣：哪個任務、誰負責、為什麼需要協調、截止日、進度、
// 最近一次回報的說明、求助內容。prompt 的 <event_card> 和 eval 報表的卡片都由這裡產生。
// 原因的說法沿用個人頁「需要協調」卡（components/dashboard/CoordinationSection.tsx）。

export const EVENT_REASON_TEXT = {
  help_unanswered: "求助無人接手",
  disputed: "重新回報後仍有疑問",
  missed: "未在期限內重新回報",
  report_missed: "回報逾期 24 小時，尚未補報",
  check_missed: "截止前檢查逾期 12 小時，尚未回報",
  deadline_passed: "任務逾期，尚未完工",
} as const;
export type EventReason = keyof typeof EVENT_REASON_TEXT;

/** 三種情境，各有固定的 3 個方案範本（lib/agent/proposal-templates.ts） */
export type EventSituation = "absent" | "help" | "disputed";

/**
 * - absent：有人消失或開天窗（沒回報、截止前檢查沒回報、過了截止日）
 * - help：有人求助但沒人願意幫
 * - disputed：回報進度被質疑兩次（重新回報後仍有疑問；被質疑後沒有在期限內重新回報也算）
 */
export function eventSituation(reason: EventReason): EventSituation {
  if (reason === "help_unanswered") return "help";
  if (reason === "disputed" || reason === "missed") return "disputed";
  return "absent";
}

export type EventCard = {
  taskTitle: string;
  milestoneName: string | null;
  ownerNames: string[];
  reason: EventReason;
  /** orange：等人出面協調；red：AI 提方案、全組投票 */
  stage: "orange" | "red";
  deadline: string | null;
  progress: number;
  /** 最近一次回報的近況說明 */
  latestNote: string | null;
  /** 求助的內容（help 情境） */
  helpText: string | null;
};

const md = (ymd: string | null) =>
  ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : "未定";

/** 卡片的每一行（prompt 與 eval 報表共用） */
export function eventCardLines(card: EventCard): string[] {
  const owners = card.ownerNames.length ? card.ownerNames.join("、") : "未指定";
  return [
    `${card.stage === "red" ? "紅色" : "橘色"}｜${EVENT_REASON_TEXT[card.reason]}`,
    `任務：${card.taskTitle}${card.milestoneName ? `（${card.milestoneName}）` : ""}`,
    `負責人：${owners}｜截止 ${md(card.deadline)}｜進度 ${card.progress}%`,
    ...(card.latestNote ? [`最近回報：${card.latestNote}`] : []),
    ...(card.helpText ? [`求助內容：${card.helpText}`] : []),
  ];
}
