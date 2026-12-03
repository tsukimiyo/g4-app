import { describe, expect, it } from "vitest";
import type { DraftTask } from "@/lib/schemas/division";
import {
  canDeleteMilestoneTask,
  isMilestoneTaskReadOnly,
  preserveCompletedDeadlines,
} from "@/components/division/milestone-task-permissions";

describe("milestone task deletion", () => {
  it("allows new tasks", () => expect(canDeleteMilestoneTask({ taskId: null }, [])).toBe(true));
  it("allows an active unstarted task", () =>
    expect(canDeleteMilestoneTask({ taskId: "a" }, [{ id: "a", progress: 0 }])).toBe(true));
  it.each([10, 25, 50, 75, 90, 100])("rejects progress %i", (progress) =>
    expect(canDeleteMilestoneTask({ taskId: "a" }, [{ id: "a", progress }])).toBe(false),
  );
  it("rejects unknown active task ids", () =>
    expect(canDeleteMilestoneTask({ taskId: "a" }, [{ id: "b", progress: 0 }])).toBe(false));
});

describe("completed task edit policy", () => {
  it.each([0, 10, 25, 50, 75, 90])("allows editing at progress %i", (progress) => {
    expect(isMilestoneTaskReadOnly(progress)).toBe(false);
  });
  it("locks completed tasks", () => expect(isMilestoneTaskReadOnly(100)).toBe(true));
  it("locks unknown progress", () => expect(isMilestoneTaskReadOnly(undefined)).toBe(true));
  const task = { taskId: "a", deadline: "2026-11-19" } as DraftTask;
  it("restores a completed task's original deadline", () => {
    expect(
      preserveCompletedDeadlines([task], [{ id: "a", progress: 100, deadline: "2026-11-20" }])[0]
        ?.deadline,
    ).toBe("2026-11-20");
  });
  it.each([0, 10, 25, 50, 75, 90])("preserves edits at progress %i", (progress) => {
    expect(
      preserveCompletedDeadlines([task], [{ id: "a", progress, deadline: "2026-11-20" }]),
    ).toEqual([task]);
  });
  it("leaves a new task unchanged", () => {
    const newTask = { ...task, taskId: null };
    expect(
      preserveCompletedDeadlines([newTask], [{ id: "a", progress: 100, deadline: "2026-11-20" }]),
    ).toEqual([newTask]);
  });
});
