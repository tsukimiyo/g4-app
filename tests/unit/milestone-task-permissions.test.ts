import { describe, expect, it } from "vitest";
import type { DraftTask } from "@/lib/schemas/division";
import {
  canDeleteMilestoneTask,
  isMilestoneEnded,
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
    expect(isMilestoneTaskReadOnly(progress, true)).toBe(false);
  });
  it("keeps completed tasks editable until the milestone ended", () =>
    expect(isMilestoneTaskReadOnly(100, false)).toBe(false));
  it("the end date itself still counts as running", () => {
    expect(isMilestoneEnded("2026-12-14", "2026-12-14")).toBe(false);
    expect(isMilestoneEnded("2026-12-14", "2026-12-15")).toBe(true);
  });
  it("locks completed tasks after the milestone ended", () =>
    expect(isMilestoneTaskReadOnly(100, true)).toBe(true));
  it("locks unknown progress", () => expect(isMilestoneTaskReadOnly(undefined, false)).toBe(true));
  const task = { taskId: "a", deadline: "2026-11-19" } as DraftTask;
  it("restores a completed task's original deadline", () => {
    expect(
      preserveCompletedDeadlines(
        [task],
        [{ id: "a", progress: 100, deadline: "2026-11-20" }],
        true,
      )[0]?.deadline,
    ).toBe("2026-11-20");
  });
  it("keeps a completed task's new deadline while the milestone is running", () => {
    expect(
      preserveCompletedDeadlines(
        [task],
        [{ id: "a", progress: 100, deadline: "2026-11-20" }],
        false,
      ),
    ).toEqual([task]);
  });
  it.each([0, 10, 25, 50, 75, 90])("preserves edits at progress %i", (progress) => {
    expect(
      preserveCompletedDeadlines([task], [{ id: "a", progress, deadline: "2026-11-20" }], true),
    ).toEqual([task]);
  });
  it("leaves a new task unchanged", () => {
    const newTask = { ...task, taskId: null };
    expect(
      preserveCompletedDeadlines(
        [newTask],
        [{ id: "a", progress: 100, deadline: "2026-11-20" }],
        true,
      ),
    ).toEqual([newTask]);
  });
});
