// 需要協調事件與求助的規則。owner：D（Week 3，spec-changes #44、#45）
// 純函式（now、票數都當參數傳入），不碰資料庫；C 的事件 API 與 D 的排程共用。
// 測試：tests/unit/event-rules.test.ts
//
// 12/10 決策：
// - 過半：全組都可以投（包括當事人），同意超過全組人數的一半才通過（3 人 2 票、4 人 3 票、5 人 3 票）。
//   發起的人算一票同意；有結果之前可以改票（以每人最後一票為準）；沒投票不算同意
// - 協調結束：過半就結束；事件開始 24 小時還沒結束 → 紅色
// - 紅色方案：某個方案先過半就採用；轉紅色 24 小時還沒採用 → 寄信給助教（不自動決定）
// - @AI 更新方案：不限次數；舊的票清空（只算這一版方案的票）；24 小時倒數不重算
// - 我來協調：全組都可以按（包括當事人）
// - 求助：同時問所有可以幫忙的人；所有在 24 小時內接受的人都成為共同負責人；24 小時沒人接受或全部婉拒 → 需要協調

const HOUR_MS = 60 * 60 * 1000;
/** 橘色、紅色、求助的等待時間都是 24 小時 */
export const EVENT_WINDOW_MS = 24 * HOUR_MS;

// ---------- 過半 ----------

/** 要幾票同意才過半（全組人數的一半以上） */
export function majorityNeeded(memberCount: number): number {
  return Math.floor(Math.max(0, memberCount) / 2) + 1;
}

export type Vote<C> = { memberId: string; choice: C; at: number };

/** 每位組員最後一票；不是組員的票不算 */
function latestByMember<C>(
  votes: readonly Vote<C>[],
  memberIds: readonly string[],
): Map<string, C> {
  const members = new Set(memberIds);
  const latest = new Map<string, Vote<C>>();
  for (const v of votes) {
    if (!members.has(v.memberId)) continue;
    const prev = latest.get(v.memberId);
    if (!prev || v.at >= prev.at) latest.set(v.memberId, v);
  }
  return new Map([...latest].map(([id, v]) => [id, v.choice]));
}

export type EndVoteResult = { yes: number; no: number; needed: number; passed: boolean };

/** 協調結束的投票：發起的人算一票同意（他之後改投不同意就以最後一票為準） */
export function endVoteResult(input: {
  memberIds: readonly string[];
  initiatorId: string;
  initiatedAt: number;
  votes: readonly Vote<boolean>[];
}): EndVoteResult {
  const choices = latestByMember(
    [{ memberId: input.initiatorId, choice: true, at: input.initiatedAt }, ...input.votes],
    input.memberIds,
  );
  const yes = [...choices.values()].filter(Boolean).length;
  const needed = majorityNeeded(new Set(input.memberIds).size);
  return { yes, no: choices.size - yes, needed, passed: yes >= needed };
}

export type ProposalVote = Vote<string> & { version: number };

export type ProposalVoteResult = {
  /** 每個方案的票數（這一版） */
  counts: Record<string, number>;
  needed: number;
  /** 過半的方案；沒有 = null（過半只可能有一個） */
  adoptedId: string | null;
};

/** 紅色方案的投票：只算目前這一版方案的票（@AI 更新方案後舊票清空） */
export function proposalVoteResult(input: {
  memberIds: readonly string[];
  proposalIds: readonly string[];
  version: number;
  votes: readonly ProposalVote[];
}): ProposalVoteResult {
  const valid = new Set(input.proposalIds);
  const choices = latestByMember(
    input.votes.filter((v) => v.version === input.version && valid.has(v.choice)),
    input.memberIds,
  );
  const counts: Record<string, number> = Object.fromEntries(input.proposalIds.map((id) => [id, 0]));
  for (const choice of choices.values()) counts[choice] = (counts[choice] ?? 0) + 1;
  const needed = majorityNeeded(new Set(input.memberIds).size);
  const adoptedId = input.proposalIds.find((id) => counts[id] >= needed) ?? null;
  return { counts, needed, adoptedId };
}

// ---------- 事件什麼時候轉色、寄信 ----------

export type EventTiming = {
  /** 事件開始（橘色）的時間 */
  startedAt: number;
  /** 轉紅色的時間；還是橘色 = null */
  redAt: number | null;
  /** 協調結束或方案送出的時間；還沒結束 = null */
  resolvedAt: number | null;
  /** 已寄信給助教的時間；還沒寄 = null */
  emailedAt: number | null;
};

export type EventStep = { kind: "turn_red"; at: number } | { kind: "email_ta"; at: number };

/** 排程現在要做的下一步；沒有 = null。只往前走：橘 → 紅 → 寄信 */
export function nextEventStep(event: EventTiming, now: number): EventStep | null {
  if (event.resolvedAt !== null || event.emailedAt !== null) return null;
  if (event.redAt === null) {
    const at = event.startedAt + EVENT_WINDOW_MS;
    return now >= at ? { kind: "turn_red", at } : null;
  }
  const at = event.redAt + EVENT_WINDOW_MS;
  return now >= at ? { kind: "email_ta", at } : null;
}

/** 畫面倒數的截止時間：橘色到轉紅、紅色到寄信；已結束或已寄信 = null */
export function eventDeadline(event: EventTiming): number | null {
  if (event.resolvedAt !== null || event.emailedAt !== null) return null;
  return (event.redAt ?? event.startedAt) + EVENT_WINDOW_MS;
}

// ---------- 協調者與貢獻 ----------

/**
 * 按下「我來協調」要不要記一筆「協調」貢獻。
 * 全組都可以協調；當事人自己協調不記（他是在處理自己的問題；12/10 待決定，目前照建議）。
 */
export function recordsCoordination(
  involvedIds: readonly string[],
  coordinatorId: string,
): boolean {
  return !involvedIds.includes(coordinatorId);
}

// ---------- 求助 ----------

/** 可以被詢問的人：求助者與這項任務的其他負責人以外的組員 */
export function helpCandidates(input: {
  memberIds: readonly string[];
  requesterId: string;
  assigneeIds: readonly string[];
}): string[] {
  return [...new Set(input.memberIds)].filter(
    (id) => id !== input.requesterId && !input.assigneeIds.includes(id),
  );
}

export type HelpAnswer = "pending" | "accepted" | "declined";

export type HelpOutcome =
  | { kind: "accepted"; helperIds: string[] }
  | { kind: "waiting"; until: number }
  | { kind: "to_coordination"; reason: "all_declined" | "timeout" | "no_candidates"; at: number };

/** 求助現在的結果；所有接受的人都是幫忙的人 */
export function helpOutcome(input: {
  askedAt: number;
  answers: readonly { memberId: string; answer: HelpAnswer; answeredAt: number | null }[];
  now: number;
}): HelpOutcome {
  const accepted = input.answers
    .filter((a) => a.answer === "accepted")
    .sort((a, b) => (a.answeredAt ?? Infinity) - (b.answeredAt ?? Infinity));
  if (accepted.length > 0) return { kind: "accepted", helperIds: accepted.map((a) => a.memberId) };
  if (input.answers.length === 0)
    return { kind: "to_coordination", reason: "no_candidates", at: input.askedAt };
  if (input.answers.every((a) => a.answer === "declined")) {
    const at = Math.max(...input.answers.map((a) => a.answeredAt ?? input.askedAt));
    return { kind: "to_coordination", reason: "all_declined", at };
  }
  const until = input.askedAt + EVENT_WINDOW_MS;
  if (input.now >= until) return { kind: "to_coordination", reason: "timeout", at: until };
  return { kind: "waiting", until };
}

// ---------- @AI ----------

/**
 * 事件聊天室的訊息是不是在叫 AI 更新方案：開頭是 @AI（不分大小寫，全形＠也算）。
 * 回傳 @AI 後面的指示（可以是空字串）；不是 = null
 */
export function agentMention(content: string): string | null {
  const match = /^\s*[@＠]ai(?![a-z0-9_])[\s:：,，]*([\s\S]*)$/iu.exec(content);
  return match ? match[1]!.trim() : null;
}

/**
 * @AI 之後系統放進事件聊天室的通知（12/14 組上決議：讓全組知道 AI 正在改方案）。
 * messages 沒有「系統」這種發送者，所以掛在傳 @AI 的人名下，畫面上認出這幾句就顯示成置中的公告。
 */
export const AI_NOTICES = {
  working: "（AI 正在依大家的討論重新提方案，請等一下）",
  done: "（AI 已經更新方案，舊的票清空了，請重新投票）",
  failed: "（AI 這次沒有提出新方案，原本的方案還在；可以再傳一次 @AI）",
} as const;
const NOTICE_TEXTS: readonly string[] = Object.values(AI_NOTICES);

export function isAiNotice(content: string): boolean {
  return NOTICE_TEXTS.includes(content);
}
