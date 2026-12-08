import { describe, expect, it } from "vitest";
import type { DraftTask } from "@/lib/schemas/division";
import {
  createFrequencyWindow,
  formatFrequencyRemaining,
  frequencyTaskChanged,
  frequencyWindowLocked,
  FREQUENCY_WINDOW_MS,
  resolveMockFrequency,
} from "@/components/division/frequency-window";

const activatedAt = Date.parse("2026-12-09T16:30:00Z"); // Taipei 12/10
const window = createFrequencyWindow("2026-12-17", activatedAt);
const unset = { reportEveryDays: null as number | null, reportTime: "20:00" };
const existing = { reportEveryDays: 5, reportTime: "19:30" };
const task: DraftTask = {
  key: "task",
  taskId: null,
  title: "製作 prototype",
  deadline: "2026-12-17",
  deadlineText: null,
  assignees: [
    { memberId: "3cdb9088-9609-42ce-9cf4-79ec0f165d50", part: "前半" },
    { memberId: "9acc8149-4db1-44a0-b927-133cabbb5997", part: null },
  ],
  evidence: [],
  confidence: null,
  reportEveryDays: null,
  reportTime: "21:00",
};

describe("Mock frequency window", () => {
  it("opens exactly 24 hours and freezes the recommendation at Taipei activation date", () => {
    expect(window).toEqual({
      expiresAt: activatedAt + FREQUENCY_WINDOW_MS,
      suggestedDays: 1,
      autoApplied: false,
    });
    expect(frequencyWindowLocked(window, window.expiresAt - 1)).toBe(false);
    expect(frequencyWindowLocked(window, window.expiresAt)).toBe(true);
    expect(frequencyWindowLocked(undefined, window.expiresAt)).toBe(false);
  });
  it("formats a nonnegative countdown", () => {
    expect(formatFrequencyRemaining(window.expiresAt, activatedAt)).toBe("24:00:00");
    expect(formatFrequencyRemaining(window.expiresAt, window.expiresAt - 1001)).toBe("00:00:02");
    expect(formatFrequencyRemaining(window.expiresAt, window.expiresAt + 1000)).toBe("00:00:00");
  });
  it("does not auto-save before expiry, applies default once at expiry", () => {
    expect(resolveMockFrequency(unset, window, window.expiresAt - 1)).toEqual({
      task: unset,
      window,
    });
    const resolved = resolveMockFrequency(unset, window, window.expiresAt);
    expect(resolved.task).toEqual({ reportEveryDays: 1, reportTime: "21:00" });
    expect(resolved.window.autoApplied).toBe(true);
    expect(resolveMockFrequency(resolved.task, resolved.window, window.expiresAt + 1000)).toEqual(
      resolved,
    );
  });
  it("keeps the saved custom frequency when the window expires", () => {
    expect(resolveMockFrequency(existing, window, window.expiresAt)).toEqual({
      task: existing,
      window,
    });
  });
  it("reopens changed tasks only, not evidence or assignee order changes", () => {
    expect(frequencyTaskChanged(task, { ...task, title: "繪製流程圖" })).toBe(true);
    expect(frequencyTaskChanged(task, { ...task, deadline: "2026-12-18" })).toBe(true);
    expect(frequencyTaskChanged(task, { ...task, assignees: task.assignees.slice(1) })).toBe(true);
    expect(
      frequencyTaskChanged(task, {
        ...task,
        assignees: [{ ...task.assignees[0]!, part: "後半" }, task.assignees[1]!],
      }),
    ).toBe(true);
    expect(
      frequencyTaskChanged(task, {
        ...task,
        assignees: [...task.assignees].reverse(),
        evidence: [0],
      }),
    ).toBe(false);
  });
});
