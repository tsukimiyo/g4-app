import { describe, expect, it, vi } from "vitest";
import { mockChannels, mockMessages } from "@/lib/mock-week2";
import {
  discussionPath,
  openMockMilestoneDiscussion,
} from "@/components/division/milestone-discussion";
import { openMilestoneDiscussion } from "@/components/division/week2-milestone-api";

const pid = "3cdb9088-9609-42ce-9cf4-79ec0f165d50";
const mid = "9acc8149-4db1-44a0-b927-133cabbb5997";
const cid = "b66cbb79-635a-49b4-b4cf-c5fb413f0909";
const channel = { id: cid, name: "M1 討論分工", milestoneId: mid };

describe("Milestone discussion", () => {
  it("creates a discussion without an edit lock", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ channel, created: true }, { status: 201 }));
    expect(await openMilestoneDiscussion({ pid, mid }, fetcher)).toEqual({
      channel,
      created: true,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe(`/api/projects/${pid}/discussions`);
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ milestoneId: mid });
  });
  it("accepts an existing discussion", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ channel, created: false }));
    expect(await openMilestoneDiscussion({ pid, mid }, fetcher)).toEqual({
      channel,
      created: false,
    });
    expect(discussionPath(pid, cid)).toBe(`/p/${pid}/chat/${cid}`);
  });
  it("rejects a discussion for another milestone", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ channel: { ...channel, milestoneId: cid }, created: true }),
      );
    await expect(openMilestoneDiscussion({ pid, mid }, fetcher)).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  });
  it("preserves API errors for retry", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json(
          { error: { code: "MILESTONE_NOT_FOUND", message: "找不到這個 Milestone" } },
          { status: 404 },
        ),
      );
    await expect(openMilestoneDiscussion({ pid, mid }, fetcher)).rejects.toMatchObject({
      code: "MILESTONE_NOT_FOUND",
      status: 404,
    });
  });
  it("reopens a real mock chat without adding a duplicate fixture", () => {
    try {
      const first = openMockMilestoneDiscussion(mid, "M1");
      expect(first.created).toBe(true);
      expect(mockChannels.find((c) => c.id === first.channel.id)).toMatchObject({
        name: "M1 討論分工",
        allowAi: true,
        isPrivate: false,
      });
      expect(mockMessages[first.channel.id]).toEqual([]);
      expect(openMockMilestoneDiscussion(mid, "M1")).toEqual({
        channel: first.channel,
        created: false,
      });
      expect(mockChannels.filter((c) => c.id === first.channel.id)).toHaveLength(1);
    } finally {
      const index = mockChannels.findIndex((c) => c.id === mid);
      if (index !== -1) mockChannels.splice(index, 1);
      delete mockMessages[mid];
    }
  });
});
