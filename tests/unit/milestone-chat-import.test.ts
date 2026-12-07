import { describe, expect, it } from "vitest";
import {
  chatMapping,
  importMilestoneChat,
  loadImportChannels,
  prepareMockChatImport,
} from "@/components/division/milestone-chat-import";
import { openMockMilestoneDiscussion } from "@/components/division/milestone-discussion";
import { mockChannels, mockMessages, mockMe } from "@/lib/mock-week2";
import { mockMembers } from "@/lib/mock-mode";

const result = {
  importId: crypto.randomUUID(),
  messageCount: 1,
  meetingDate: "2026-12-07",
  speakers: [
    { speakerRaw: mockMe.displayName, suggestedMemberId: mockMe.id, matchedBy: "exact" as const },
  ],
  autoMapped: true,
};
describe("Milestone chat import", () => {
  it("posts the scoped channel and lease to the chat import endpoint", async () => {
    const pid = crypto.randomUUID(),
      mid = crypto.randomUUID(),
      cid = crypto.randomUUID(),
      token = crypto.randomUUID();
    expect(
      await importMilestoneChat(pid, mid, cid, token, async (url, init) => {
        expect(url).toBe(`/api/projects/${pid}/imports/chat`);
        expect(init?.method).toBe("POST");
        expect(JSON.parse(init?.body as string)).toEqual({
          channelId: cid,
          milestoneId: mid,
          lockToken: token,
        });
        return Response.json(result, { status: 201 });
      }),
    ).toEqual(result);
  });
  it("retains the server's no-new-message error", async () => {
    const uid = () => crypto.randomUUID();
    await expect(
      importMilestoneChat(uid(), uid(), uid(), uid(), async () =>
        Response.json(
          { error: { code: "NO_NEW_MESSAGES", message: "沒有新訊息" } },
          { status: 409 },
        ),
      ),
    ).rejects.toMatchObject({ code: "NO_NEW_MESSAGES", status: 409 });
  });
  it("uses automatic mapping without a speaker page", () => {
    expect(chatMapping(result).mappings[0]?.memberId).toBe(mockMe.id);
    expect(() => chatMapping({ ...result, autoMapped: false })).toThrow();
    expect(() => chatMapping({ ...result, meetingDate: null })).toThrow();
  });
  it("shows AI permission and excludes inaccessible private channels", async () => {
    const cid = crypto.randomUUID();
    mockChannels.push({
      id: cid,
      name: "private",
      isPrivate: true,
      isDefault: false,
      allowAi: true,
      memberIds: [],
    });
    try {
      const rows = await loadImportChannels("demo", true);
      expect(rows.some((c) => c.id === cid)).toBe(false);
      expect(rows.find((c) => c.id === "mock-all")?.allowAi).toBe(false);
      expect(() => prepareMockChatImport("mock-all", mockMembers)).toThrow();
    } finally {
      mockChannels.splice(
        mockChannels.findIndex((c) => c.id === cid),
        1,
      );
    }
  });
  it("advances mock message cursor only after successful extraction", () => {
    const cid = openMockMilestoneDiscussion(crypto.randomUUID(), "測試").channel.id;
    try {
      expect(() => prepareMockChatImport(cid, mockMembers)).toThrow();
      mockMessages[cid] = [
        { id: "a", senderId: mockMe.id, content: "整理報告", createdAt: "2026-12-07T00:00:00Z" },
      ];
      const prepared = prepareMockChatImport(cid, mockMembers);
      expect(prepareMockChatImport(cid, mockMembers).result.messageCount).toBe(1);
      prepared.complete();
      expect(() => prepareMockChatImport(cid, mockMembers)).toThrow();
      mockMessages[cid]!.push({
        id: "b",
        senderId: mockMe.id,
        content: "修改報告",
        createdAt: "2026-12-07T00:01:00Z",
      });
      expect(prepareMockChatImport(cid, mockMembers).result.messageCount).toBe(1);
    } finally {
      delete mockMessages[cid];
      mockChannels.splice(
        mockChannels.findIndex((c) => c.id === cid),
        1,
      );
    }
  });
});
