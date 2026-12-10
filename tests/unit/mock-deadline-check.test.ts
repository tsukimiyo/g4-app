import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearMockDeadlineCheck,
  enableMockDeadlineCheck,
  mockDeadlineCheck,
} from "@/components/dashboard/mock-deadline-check";
import type { DashboardTask } from "@/components/dashboard/dashboard-model";
const task: DashboardTask = {
  id: "a",
  title: "任務",
  milestoneId: "m",
  milestoneName: "階段",
  deadline: "2026-12-14",
  progress: 50,
  reportEveryDays: null,
};
beforeEach(() => {
  const map = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => map.set(key, value),
    removeItem: (key: string) => map.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());
describe("Mock deadline check preview", () => {
  it("only affects the selected unfinished task and does not mutate the original", () => {
    expect(mockDeadlineCheck(task)).toBe(task);
    enableMockDeadlineCheck(task.id);
    expect(mockDeadlineCheck(task, new Date("2026-12-12T00:00:00Z"))).toMatchObject({
      deadlineCheck: true,
      noteRequired: true,
      reportOverdue: false,
      nextReportAt: "2026-12-13T13:00:00.000Z",
    });
    expect(task.reportEveryDays).toBeNull();
    const other = { ...task, id: "b" };
    expect(mockDeadlineCheck(other)).toBe(other);
    const completed = { ...task, progress: 100 };
    expect(mockDeadlineCheck(completed)).toBe(completed);
  });
  it("clears the preview after submission or explicit reset", () => {
    enableMockDeadlineCheck(task.id);
    clearMockDeadlineCheck("b");
    expect(mockDeadlineCheck(task).noteRequired).toBe(true);
    clearMockDeadlineCheck(task.id);
    expect(mockDeadlineCheck(task)).toBe(task);
    enableMockDeadlineCheck(task.id);
    clearMockDeadlineCheck();
    expect(mockDeadlineCheck(task)).toBe(task);
  });
});
