// owner: A | Mock discussion channels reuse B's in-memory chat fixtures.
import { mockChannels, mockMessages } from "@/lib/mock-week2";
import { DiscussionInput, type DiscussionResult } from "@/lib/schemas/week2-imports";

export function openMockMilestoneDiscussion(mid: string, milestoneName: string): DiscussionResult {
  const { milestoneId } = DiscussionInput.parse({ milestoneId: mid });
  // Stable UUID per milestone in the mock channel namespace (separate from milestones).
  const channelId = milestoneId;
  const existing = mockChannels.find((channel) => channel.id === channelId);
  if (existing) {
    return { channel: { id: existing.id, name: existing.name, milestoneId }, created: false };
  }
  const name = `${milestoneName.trim().slice(0, 94)} 討論分工`;
  mockChannels.push({
    id: channelId,
    name,
    isPrivate: false,
    isDefault: false,
    allowAi: true,
    memberIds: [],
  });
  mockMessages[channelId] = [];
  return { channel: { id: channelId, name, milestoneId }, created: true };
}

export function discussionPath(pid: string, channelId: string) {
  return `/p/${encodeURIComponent(pid)}/chat/${encodeURIComponent(channelId)}`;
}
