// owner：D（Week 3）
import { describe, expect, it } from "vitest";
import {
  AI_NOTICES,
  agentMention,
  endVoteResult,
  EVENT_WINDOW_MS,
  eventDeadline,
  helpCandidates,
  helpOutcome,
  isAiNotice,
  majorityNeeded,
  nextEventStep,
  proposalVoteResult,
  recordsCoordination,
} from "@/lib/rules/event-rules";

const H = 60 * 60 * 1000;
const three = ["a", "b", "c"];

describe("majorityNeeded", () => {
  it("超過全組人數的一半：3 人 2 票、4 人 3 票、5 人 3 票", () => {
    expect([1, 2, 3, 4, 5].map(majorityNeeded)).toEqual([1, 2, 2, 3, 3]);
  });
});

describe("endVoteResult", () => {
  const base = { memberIds: three, initiatorId: "a", initiatedAt: 0, votes: [] };
  it("發起的人算一票；3 人組再一票同意就結束", () => {
    expect(endVoteResult(base)).toEqual({ yes: 1, no: 0, needed: 2, passed: false });
    expect(endVoteResult({ ...base, votes: [{ memberId: "c", choice: true, at: 1 }] }).passed).toBe(
      true,
    );
  });
  it("當事人也可以投；沒投票不算同意", () => {
    const r = endVoteResult({ ...base, votes: [{ memberId: "b", choice: false, at: 1 }] });
    expect(r).toEqual({ yes: 1, no: 1, needed: 2, passed: false });
  });
  it("以每人最後一票為準（發起的人也能改投）；不是組員的票不算", () => {
    const r = endVoteResult({
      ...base,
      votes: [
        { memberId: "b", choice: true, at: 1 },
        { memberId: "b", choice: false, at: 2 },
        { memberId: "a", choice: false, at: 3 },
        { memberId: "x", choice: true, at: 4 },
      ],
    });
    expect(r).toEqual({ yes: 0, no: 2, needed: 2, passed: false });
  });
});

describe("proposalVoteResult", () => {
  const base = { memberIds: ["a", "b", "c", "d"], proposalIds: ["p1", "p2", "p3"], version: 2 };
  it("某個方案過半（4 人 3 票）才採用", () => {
    const votes = [
      { memberId: "a", choice: "p1", at: 1, version: 2 },
      { memberId: "b", choice: "p1", at: 1, version: 2 },
      { memberId: "c", choice: "p2", at: 1, version: 2 },
    ];
    expect(proposalVoteResult({ ...base, votes })).toEqual({
      counts: { p1: 2, p2: 1, p3: 0 },
      needed: 3,
      adoptedId: null,
    });
    const more = [...votes, { memberId: "d", choice: "p1", at: 2, version: 2 }];
    expect(proposalVoteResult({ ...base, votes: more }).adoptedId).toBe("p1");
  });
  it("@AI 更新方案後只算新版的票；改投以最後一票為準", () => {
    const votes = [
      { memberId: "a", choice: "p1", at: 1, version: 1 },
      { memberId: "b", choice: "p1", at: 1, version: 1 },
      { memberId: "c", choice: "p1", at: 1, version: 1 },
      { memberId: "a", choice: "p2", at: 2, version: 2 },
      { memberId: "a", choice: "p3", at: 3, version: 2 },
      { memberId: "b", choice: "zz", at: 3, version: 2 },
    ];
    const r = proposalVoteResult({ ...base, votes });
    expect(r.counts).toEqual({ p1: 0, p2: 0, p3: 1 });
    expect(r.adoptedId).toBeNull();
  });
});

describe("nextEventStep / eventDeadline", () => {
  const orange = { startedAt: 0, redAt: null, resolvedAt: null, emailedAt: null };
  it("橘色 24 小時沒結束 → 轉紅色", () => {
    expect(nextEventStep(orange, EVENT_WINDOW_MS - 1)).toBeNull();
    expect(nextEventStep(orange, EVENT_WINDOW_MS)).toEqual({
      kind: "turn_red",
      at: EVENT_WINDOW_MS,
    });
    expect(eventDeadline(orange)).toBe(EVENT_WINDOW_MS);
  });
  it("紅色從轉紅開始算 24 小時 → 寄信", () => {
    const red = { ...orange, redAt: 30 * H };
    expect(nextEventStep(red, 53 * H)).toBeNull();
    expect(nextEventStep(red, 54 * H)).toEqual({ kind: "email_ta", at: 54 * H });
    expect(eventDeadline(red)).toBe(54 * H);
  });
  it("已結束或已寄信 → 不再有下一步", () => {
    expect(nextEventStep({ ...orange, resolvedAt: 1 }, 99 * H)).toBeNull();
    expect(nextEventStep({ ...orange, redAt: 24 * H, emailedAt: 48 * H }, 99 * H)).toBeNull();
    expect(eventDeadline({ ...orange, resolvedAt: 1 })).toBeNull();
  });
});

describe("recordsCoordination", () => {
  it("當事人也可以協調，但自己協調不記協調貢獻", () => {
    expect(recordsCoordination(["b"], "a")).toBe(true);
    expect(recordsCoordination(["a", "b"], "a")).toBe(false);
  });
});

describe("helpCandidates / helpOutcome", () => {
  it("不問求助者與共同負責人", () => {
    expect(
      helpCandidates({
        memberIds: ["a", "b", "c", "d"],
        requesterId: "a",
        assigneeIds: ["a", "b"],
      }),
    ).toEqual(["c", "d"]);
  });
  const pending = (memberId: string) => ({
    memberId,
    answer: "pending" as const,
    answeredAt: null,
  });
  it("所有接受的人都是幫忙的人", () => {
    expect(
      helpOutcome({
        askedAt: 0,
        now: 2 * H,
        answers: [
          { memberId: "c", answer: "accepted", answeredAt: 2 * H },
          { memberId: "d", answer: "accepted", answeredAt: 1 * H },
        ],
      }),
    ).toEqual({ kind: "accepted", helperIds: ["d", "c"] });
  });
  it("還有人沒回 → 等到 24 小時；逾時 → 需要協調", () => {
    const answers = [pending("c"), { memberId: "d", answer: "declined" as const, answeredAt: H }];
    expect(helpOutcome({ askedAt: 0, now: 23 * H, answers })).toEqual({
      kind: "waiting",
      until: EVENT_WINDOW_MS,
    });
    expect(helpOutcome({ askedAt: 0, now: 24 * H, answers })).toEqual({
      kind: "to_coordination",
      reason: "timeout",
      at: EVENT_WINDOW_MS,
    });
  });
  it("全部婉拒 → 馬上需要協調；沒有可以問的人 → 直接需要協調", () => {
    const answers = [
      { memberId: "c", answer: "declined" as const, answeredAt: H },
      { memberId: "d", answer: "declined" as const, answeredAt: 3 * H },
    ];
    expect(helpOutcome({ askedAt: 0, now: 3 * H, answers })).toEqual({
      kind: "to_coordination",
      reason: "all_declined",
      at: 3 * H,
    });
    expect(helpOutcome({ askedAt: 5, now: 5, answers: [] })).toEqual({
      kind: "to_coordination",
      reason: "no_candidates",
      at: 5,
    });
  });
});

describe("agentMention", () => {
  it("開頭是 @AI 就回傳後面的指示", () => {
    expect(agentMention("@AI 改成讓小華接手一半")).toBe("改成讓小華接手一半");
    expect(agentMention("  ＠ai：請重新整理")).toBe("請重新整理");
    expect(agentMention("@AI")).toBe("");
  });
  it("不在開頭或只是字首相同 → 不是", () => {
    expect(agentMention("我覺得 @AI 可以")).toBeNull();
    expect(agentMention("@AIDA 你好")).toBeNull();
    expect(agentMention("今天開會")).toBeNull();
  });
});

describe("isAiNotice", () => {
  it("只認得系統放的通知，而且通知本身不會再觸發 @AI", () => {
    for (const text of Object.values(AI_NOTICES)) {
      expect(isAiNotice(text)).toBe(true);
      expect(agentMention(text)).toBeNull();
    }
    expect(isAiNotice("AI 正在改嗎？")).toBe(false);
  });
});
