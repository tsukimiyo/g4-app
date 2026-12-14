// 事件聊天室：訊息之間標出事件發生了什麼（轉紅色、發起結束投票、選了哪個方案、結束、寄信）。owner：D（12/13 組上回饋）
// 純函式；測試：tests/unit/event-room-model.test.ts
import { proposalText } from "@/components/events/event-model";
import type { Week3EventDetail } from "@/lib/schemas/week3-events";
import { markerIndex } from "./chat-draft-model";

export type EventMarker = {
  key: string;
  /** 排在第幾則訊息之後；-1 = 所有已載入的訊息之前 */
  index: number;
  tone: "info" | "ok" | "danger";
  text: string;
};

/** 事件的時間點，照時間排好，放到對應的訊息後面 */
export function eventMarkers(
  detail: Week3EventDetail,
  messages: readonly { createdAt: string }[],
  nameOf: (memberId: string) => string,
): EventMarker[] {
  const e = detail.event;
  const red = e.severity === "red";
  const list: (Omit<EventMarker, "index"> & { at: string })[] = [];
  const add = (key: string, at: string | null, tone: EventMarker["tone"], text: string) => {
    if (at) list.push({ key, at, tone, text });
  };
  add("red", e.redAt, "danger", "轉成紅色事件：AI 會提出方案，全組投票選一個");
  if (e.endVoteStartedAt && e.endVoteStartedBy) {
    add(
      "end-vote",
      e.endVoteStartedAt,
      "info",
      `${nameOf(e.endVoteStartedBy)} 發起了${red ? "結束事件" : "協調結束"}投票`,
    );
  }
  if (e.adoptedProposalId) {
    const i = e.aiProposals.findIndex((p) => p.id === e.adoptedProposalId);
    const title = i >= 0 ? proposalText(e.aiProposals[i]!, i).title : "AI 方案";
    add("adopted", e.adoptedAt, "ok", `全組過半選了方案「${title}」`);
  }
  add(
    "resolved",
    e.resolvedAt,
    "ok",
    e.adoptedProposalId
      ? "採用方案的分工已送出，事件結束"
      : red
        ? "全組過半同意，事件結束"
        : "全組過半同意，協調結束",
  );
  add("emailed", e.emailedAt, "danger", "沒有在期限內選出方案，已寄信通知助教");
  return list
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map(({ at, ...m }) => ({ ...m, index: markerIndex(messages, at) }));
}
