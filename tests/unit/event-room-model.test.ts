// owner：D（12/13 事件聊天室的事件標記）
import { describe, expect, it } from "vitest";
import { eventMarkers } from "@/components/chat/event-room-model";
import { reasonText } from "@/components/events/event-model";
import type { Week3EventDetail } from "@/lib/schemas/week3-events";

const ME = "11111111-1111-4111-8111-111111111111";

function detail(over: Partial<Week3EventDetail["event"]> = {}): Week3EventDetail {
  return {
    event: {
      id: "33333333-3333-4333-8333-333333333333",
      projectId: "44444444-4444-4444-8444-444444444444",
      taskId: "55555555-5555-4555-8555-555555555555",
      type: "coordination",
      reason: "deadline_passed",
      involvedMemberIds: [],
      coordinatorId: null,
      status: "open",
      severity: "red",
      startedAt: "2026-12-12T08:00:00.000Z",
      redAt: "2026-12-13T08:00:00.000Z",
      resolvedAt: null,
      emailedAt: null,
      expiresAt: "2026-12-14T08:00:00.000Z",
      endVoteStartedBy: null,
      endVoteStartedAt: null,
      aiSummary: null,
      aiProposals: [
        { id: "p1", title: "加共同負責" },
        { id: "p2", title: "縮小範圍" },
        { id: "p3", title: "換人負責" },
      ],
      proposalVersion: 1,
      adoptedProposalId: null,
      adoptedDraftId: null,
      adoptedAt: null,
      ...over,
    },
    channelId: null,
    memberCount: 5,
    needed: 3,
    endVote: null,
    proposalVote: { counts: {}, needed: 3, adoptedId: null },
    myEndVote: null,
    myProposalVote: null,
    canSubmit: false,
  };
}

const messages = [
  { createdAt: "2026-12-13T07:00:00.000Z" },
  { createdAt: "2026-12-13T09:00:00.000Z" },
  { createdAt: "2026-12-13T11:00:00.000Z" },
];
const nameOf = (id: string) => (id === ME ? "我" : "柏翰");

describe("eventMarkers", () => {
  it("選了哪個方案放在當時的訊息後面", () => {
    const d = detail({
      adoptedProposalId: "p2",
      adoptedAt: "2026-12-13T10:00:00.000Z",
    });
    expect(eventMarkers(d, messages, nameOf)).toEqual([
      { key: "red", index: 0, tone: "danger", text: "轉為 AI 輔助協調：AI 會提出建議，由全組投票" },
      { key: "adopted", index: 1, tone: "ok", text: "全組過半選了提案「縮小範圍」" },
    ]);
  });
  it("結束投票與結束：誰發起、怎麼結束", () => {
    const d = detail({
      endVoteStartedBy: "x",
      endVoteStartedAt: "2026-12-13T09:30:00.000Z",
      resolvedAt: "2026-12-13T12:00:00.000Z",
      status: "resolved",
    });
    expect(eventMarkers(d, messages, nameOf).map((m) => [m.key, m.index, m.text])).toEqual([
      ["red", 0, "轉為 AI 輔助協調：AI 會提出建議，由全組投票"],
      ["end-vote", 1, "柏翰 發起了結束協調投票"],
      ["resolved", 2, "全組過半同意，協調已結束"],
    ]);
  });
  it("比所有訊息都早 → index -1", () => {
    const d = detail({ redAt: "2026-12-13T06:00:00.000Z" });
    expect(eventMarkers(d, messages, nameOf)[0]?.index).toBe(-1);
  });
});

describe("reasonText", () => {
  it("事件原因代碼顯示成中文，不認得的照原文", () => {
    expect(reasonText("report_missed")).toBe("回報逾期 24 小時，尚未補報");
    expect(reasonText("disputed")).toBe("重新回報後仍有疑問");
    expect(reasonText("其他原因")).toBe("其他原因");
  });
});
