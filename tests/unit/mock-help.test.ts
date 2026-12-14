import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMockHelp,
  mockHelpOutcome,
  mockHelpCoordinationEvents,
  readMockHelp,
  replyMockHelp,
} from "@/components/help/mock-help";
import { EVENT_WINDOW_MS } from "@/lib/rules/event-rules";

const input = {
  taskId: "task",
  milestoneId: "milestone",
  taskTitle: "Prototype",
  milestoneName: "期末",
  requesterId: "a",
  content: " 需要協助 ",
  memberIds: ["a", "b", "c", "d"],
  assigneeIds: ["a", "d"],
  now: 1000,
};
beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("Mock help flow", () => {
  it("asks eligible members simultaneously and excludes existing assignees", () => {
    const request = createMockHelp(input);
    expect(request.content).toBe("需要協助");
    expect(request.answers.map((a) => a.memberId)).toEqual(["b", "c"]);
    expect(mockHelpOutcome(request, 1001).kind).toBe("waiting");
  });
  it("rejects blank and duplicate requests", () => {
    expect(() => createMockHelp({ ...input, content: " " })).toThrow();
    createMockHelp(input);
    expect(() => createMockHelp(input)).toThrow();
  });
  it("lets multiple invited members join within 24 hours", () => {
    const request = createMockHelp(input);
    const join = vi.fn();
    replyMockHelp(request.id, "b", "accepted", join, 1001);
    expect(join).toHaveBeenCalledWith(request, "b");
    expect(mockHelpOutcome(readMockHelp()[0]!, 1002)).toEqual({ kind: "accepted", helperIds: ["b"] });
    replyMockHelp(request.id, "c", "accepted", join, 1002);
    expect(mockHelpOutcome(readMockHelp()[0]!, 1003)).toEqual({ kind: "accepted", helperIds: ["b", "c"] });
    expect(join).toHaveBeenCalledTimes(2);
  });
  it("does not escalate or accept late replies after a helper has joined", () => {
    const request = createMockHelp(input);
    const join = vi.fn();
    replyMockHelp(request.id, "b", "accepted", join, 1001);
    const now = input.now + EVENT_WINDOW_MS;
    expect(() => replyMockHelp(request.id, "c", "accepted", join, now)).toThrow();
    expect(mockHelpOutcome(readMockHelp()[0]!, now)).toEqual({ kind: "accepted", helperIds: ["b"] });
    expect(join).toHaveBeenCalledTimes(1);
  });
  it("waits after one decline and escalates when everyone declines", () => {
    const request = createMockHelp(input);
    const join = vi.fn();
    replyMockHelp(request.id, "b", "declined", join, 1001);
    expect(mockHelpOutcome(readMockHelp()[0]!, 1002).kind).toBe("waiting");
    replyMockHelp(request.id, "c", "declined", join, 1002);
    expect(mockHelpOutcome(readMockHelp()[0]!, 1003)).toMatchObject({
      kind: "to_coordination",
      reason: "all_declined",
    });
    expect(join).not.toHaveBeenCalled();
  });
  it("expires after 24 hours and blocks late replies", () => {
    const request = createMockHelp(input);
    const now = input.now + EVENT_WINDOW_MS;
    expect(mockHelpOutcome(request, now)).toMatchObject({
      kind: "to_coordination",
      reason: "timeout",
    });
    expect(() => replyMockHelp(request.id, "b", "accepted", vi.fn(), now)).toThrow();
  });
  it("escalates immediately if no eligible member exists", () => {
    const request = createMockHelp({ ...input, memberIds: ["a", "d"] });
    expect(mockHelpOutcome(request, 1000)).toMatchObject({
      kind: "to_coordination",
      reason: "no_candidates",
    });
  });
});

const task = {
  id: input.taskId,
  title: input.taskTitle,
  progress: 0,
  milestoneId: input.milestoneId,
  milestoneName: input.milestoneName,
  assignees: [
    { memberId: "a", displayName: "A" },
    { memberId: "d", displayName: "D" },
  ],
};

describe("Mock help coordination cards", () => {
  it("starts a stable 24-hour event when the last candidate declines", () => {
    const request = createMockHelp(input);
    replyMockHelp(request.id, "b", "declined", vi.fn(), 2000);
    expect(mockHelpCoordinationEvents(readMockHelp(), [task], 2001)).toEqual([]);
    replyMockHelp(request.id, "c", "declined", vi.fn(), 3000);
    const events = mockHelpCoordinationEvents(readMockHelp(), [task], 4000);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      key: `help:${request.id}`,
      reason: "help_unanswered",
      assignees: task.assignees,
      startedAt: new Date(3000).toISOString(),
      deadlineAt: new Date(3000 + EVENT_WINDOW_MS).toISOString(),
    });
    expect(mockHelpCoordinationEvents(readMockHelp(), [task], 5000)).toEqual(events);
  });
  it("creates a timeout event at the original expiry and shifts display timestamps together", () => {
    const request = createMockHelp(input);
    const at = input.now + EVENT_WINDOW_MS;
    const events = mockHelpCoordinationEvents([request], [task], at + 1000, 60);
    expect(events[0]?.startedAt).toBe(new Date(at + 3600000).toISOString());
    expect(events[0]?.deadlineAt).toBe(new Date(at + EVENT_WINDOW_MS + 3600000).toISOString());
  });
  it("creates an immediate event when no candidate exists", () => {
    const request = createMockHelp({ ...input, memberIds: ["a", "d"] });
    expect(mockHelpCoordinationEvents([request], [task], input.now)[0]?.startedAt).toBe(
      new Date(input.now).toISOString(),
    );
  });
  it("does not show accepted, completed or deleted tasks as failed-help events", () => {
    const request = createMockHelp(input);
    replyMockHelp(request.id, "b", "accepted", vi.fn(), 2000);
    expect(mockHelpCoordinationEvents(readMockHelp(), [task], 3000)).toEqual([]);
    expect(
      mockHelpCoordinationEvents(
        [request],
        [{ ...task, progress: 100 }],
        input.now + EVENT_WINDOW_MS,
      ),
    ).toEqual([]);
    expect(mockHelpCoordinationEvents([request], [], input.now + EVENT_WINDOW_MS)).toEqual([]);
  });
});
