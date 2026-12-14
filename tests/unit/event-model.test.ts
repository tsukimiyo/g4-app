import { describe, expect, it } from "vitest";
import {
  countdown,
  permissions,
  proposalText,
  statusText,
  taEmailWarning,
} from "@/components/events/event-model";
import type { Week3EventDetail } from "@/lib/schemas/week3-events";

const NOW = Date.parse("2026-12-12T12:00:00.000Z");
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function detail(
  over: Partial<Week3EventDetail["event"]> = {},
  rest: Partial<Week3EventDetail> = {},
) {
  const event: Week3EventDetail["event"] = {
    id: "33333333-3333-4333-8333-333333333333",
    projectId: "44444444-4444-4444-8444-444444444444",
    taskId: "55555555-5555-4555-8555-555555555555",
    type: "coordination",
    reason: "截止日已過",
    involvedMemberIds: [OTHER],
    coordinatorId: null,
    status: "open",
    severity: "orange",
    startedAt: "2026-12-12T08:00:00.000Z",
    redAt: null,
    resolvedAt: null,
    emailedAt: null,
    expiresAt: "2026-12-13T08:00:00.000Z",
    endVoteStartedBy: null,
    endVoteStartedAt: null,
    aiSummary: null,
    aiProposals: [],
    proposalVersion: 0,
    adoptedProposalId: null,
    adoptedDraftId: null,
    adoptedAt: null,
    ...over,
  };
  return {
    event,
    channelId: null,
    memberCount: 5,
    needed: 3,
    endVote: null,
    proposalVote: { counts: {}, needed: 3, adoptedId: null },
    myEndVote: null,
    myProposalVote: null,
    canSubmit: false,
    ...rest,
  } satisfies Week3EventDetail;
}

describe("countdown", () => {
  it("顯示剩幾小時幾分", () => {
    expect(countdown("2026-12-12T17:30:00.000Z", NOW)).toBe("還剩 5 小時 30 分");
    expect(countdown("2026-12-12T12:10:00.000Z", NOW)).toBe("還剩 10 分");
  });
  it("到期或沒有期限 = null", () => {
    expect(countdown("2026-12-12T11:00:00.000Z", NOW)).toBeNull();
    expect(countdown(null, NOW)).toBeNull();
  });
});

describe("statusText", () => {
  it("寄信之後（測試專題也真的寄，12/13）", () => {
    expect(statusText(detail({ status: "emailed" }).event)).toBe("已寄信通知助教");
  });
});

describe("permissions", () => {
  it("全組都可以出面協調，包括當事人", () => {
    expect(permissions(detail(), ME, NOW).claim).toBe(true);
    expect(permissions(detail({ involvedMemberIds: [ME] }), ME, NOW).claim).toBe(true);
  });
  it("協調人才能發起結束投票；投票中大家都能投", () => {
    const coordinating = detail({ coordinatorId: ME, status: "coordinating" });
    expect(permissions(coordinating, ME, NOW).startEnd).toBe(true);
    expect(permissions(coordinating, OTHER, NOW).startEnd).toBe(false);
    const voting = detail(
      { coordinatorId: ME, endVoteStartedAt: "2026-12-12T11:00:00.000Z" },
      { endVote: { yes: 1, no: 0, passed: false, needed: 3 } },
    );
    expect(permissions(voting, OTHER, NOW).voteEnd).toBe(true);
  });
  it("紅色事件還沒採用方案時，任何人都可以發起結束投票（12/13）", () => {
    const red = detail({ severity: "red", redAt: "2026-12-12T08:00:00.000Z" });
    expect(permissions(red, OTHER, NOW).startEnd).toBe(true);
    expect(
      permissions({ ...red, event: { ...red.event, adoptedProposalId: "p1" } }, OTHER, NOW)
        .startEnd,
    ).toBe(false);
    const voting = detail(
      {
        severity: "red",
        redAt: "2026-12-12T08:00:00.000Z",
        endVoteStartedAt: "2026-12-12T09:00:00.000Z",
      },
      { endVote: { yes: 1, no: 0, passed: false, needed: 3 } },
    );
    expect(permissions(voting, OTHER, NOW).startEnd).toBe(false);
    expect(permissions(voting, OTHER, NOW).voteEnd).toBe(true);
  });
  it("紅色事件有方案、還沒採用才能投；過期都不能按", () => {
    const red = detail({
      severity: "red",
      redAt: "2026-12-12T08:00:00.000Z",
      aiProposals: [{ id: "p1" }],
    });
    expect(permissions(red, ME, NOW).voteProposal).toBe(true);
    expect(
      permissions({ ...red, event: { ...red.event, adoptedProposalId: "p1" } }, ME, NOW)
        .voteProposal,
    ).toBe(false);
    expect(permissions(detail({ expiresAt: "2026-12-12T09:00:00.000Z" }), ME, NOW).claim).toBe(
      false,
    );
  });
});

describe("proposalText", () => {
  it("照 E 的方案欄位顯示，缺欄位時用方案編號", () => {
    expect(
      proposalText(
        {
          id: "a",
          template: "absent_scope_cut",
          templateLabel: "縮小範圍",
          title: "只更新主要流程",
          summary: "次要流程放到下一個 Milestone",
          dropped: "次要流程圖",
          changes: [{ taskId: null, title: "x", assignees: null, deadline: null }],
        },
        0,
      ),
    ).toEqual({
      label: "縮小範圍",
      title: "只更新主要流程",
      body: "次要流程放到下一個 Milestone",
      points: ["這次不做：次要流程圖"],
    });
    expect(proposalText({ id: "b", dropped: null }, 1)).toEqual({
      label: null,
      title: "方案 2",
      body: null,
      points: [],
    });
  });
});

describe("taEmailWarning", () => {
  it("還沒到期：說會寄信給助教", () => {
    expect(taEmailWarning("waiting", false)).toBe("沒選出方案，就會寄信給助教！");
    expect(taEmailWarning("waiting", false, true)).toBe("分工沒送出，就會寄信給助教！");
  });
  it("寄不出去就照實說", () => {
    expect(taEmailWarning("no_address", false)).toContain("還沒填 Email");
    expect(taEmailWarning("not_configured", true)).toContain("尚未寄信");
    expect(taEmailWarning("retry", true)).toContain("寄信失敗");
  });
});
