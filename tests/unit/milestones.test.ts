import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Milestone, CreateMilestoneInput } from "@/lib/schemas/week2";
import {
  milestoneStatus,
  milestoneSummary,
  milestoneProgressColor,
  dateLabel,
  selectActiveTasks,
  groupMilestoneTasks,
} from "@/components/milestone/milestone-summary";
import mock from "@/mocks/milestones.json";
import members from "@/mocks/members.json";

describe("milestone presentation", () => {
  it("uses the same task palette at exact progress levels", () => {
    expect(milestoneProgressColor(100)).toBe("var(--color-progress-100)");
    expect(milestoneProgressColor(25)).toBe("var(--color-progress-25)");
  });
  it("interpolates arbitrary completion ratios without rounding to a task stage", () => {
    const summary = milestoneSummary([{ progress: 100 }, { progress: 0 }, { progress: 0 }]);
    expect(summary.percent).toBeCloseTo(100 / 3);
    expect(milestoneProgressColor(summary.percent)).toContain(
      "color-mix(in srgb, var(--color-progress-25), var(--color-progress-50)",
    );
  });
  it("counts completed tasks only", () =>
    expect(
      milestoneSummary([{ progress: 100 }, { progress: 90 }, { progress: 100 }]),
    ).toMatchObject({ total: 3, completed: 2, done: false }));
  it("does not mark empty milestones complete", () =>
    expect(milestoneSummary([])).toEqual({ total: 0, completed: 0, percent: 0, done: false }));
  it("marks all completed", () =>
    expect(milestoneSummary([{ progress: 100 }])).toEqual({
      total: 1,
      completed: 1,
      percent: 100,
      done: true,
    }));
  it("prioritizes completed over due dates", () =>
    expect(milestoneStatus("2026-12-04", true, "2026-12-04")).toBe("已完成"));
  it("handles due today, overdue, future", () => {
    expect(milestoneStatus("2026-12-04", false, "2026-12-04")).toBe("今天截止");
    expect(milestoneStatus("2026-12-03", false, "2026-12-04")).toBe("已逾期");
    expect(milestoneStatus("2026-12-05", false, "2026-12-04")).toBeNull();
  });
  it("formats date without timezone shift", () => expect(dateLabel("2026-12-04")).toBe("12/4"));
  it("validates mock milestones against the shared schema", () =>
    expect(z.array(Milestone).safeParse(mock.milestones).success).toBe(true));
  it("checks mock associations", () => {
    for (const task of mock.tasks) {
      const milestone = mock.milestones.find((item) => item.id === task.milestoneId);
      expect(milestone).toBeDefined();
      expect(task.deadline >= milestone!.startDate && task.deadline <= milestone!.endDate).toBe(
        true,
      );
      expect(
        task.assigneeIds.every((id) => members.members.some((member) => member.id === id)),
      ).toBe(true);
    }
  });
  it("excludes historical and mismatched milestone tasks", () => {
    const rows = [
      { id: "old", milestone_id: "m1", draft_id: "old-draft" },
      { id: "current", milestone_id: "m1", draft_id: "active-draft" },
      { id: "mismatch", milestone_id: "m2", draft_id: "active-draft" },
      { id: "legacy", milestone_id: null, draft_id: "legacy-draft" },
    ];
    expect(
      selectActiveTasks(rows, [
        { id: "active-draft", milestone_id: "m1" },
        { id: "legacy-draft", milestone_id: null },
      ]).map((row) => row.id),
    ).toEqual(["current"]);
  });
  it("rejects reversed dates using C's schema", () =>
    expect(
      CreateMilestoneInput.safeParse({
        name: "test",
        startDate: "2026-12-05",
        endDate: "2026-12-04",
      }).success,
    ).toBe(false));
});

describe("groupMilestoneTasks", () => {
  it("puts me first, preserves shared tasks, empty members and unassigned tasks", () => {
    const people = [{ id: "a", displayName: "A" }, { id: "b", displayName: "B" }, { id: "c", displayName: "C" }];
    const tasks = [
      { id: "shared", assigneeIds: ["a", "b"] },
      { id: "only-a", assigneeIds: ["a"] },
      { id: "unassigned", assigneeIds: [] },
      { id: "unknown", assigneeIds: ["missing"] },
    ];
    const groups = groupMilestoneTasks(tasks, people, "b");
    expect(groups.map((g) => [g.label, g.tasks.map((t) => t.id)])).toEqual([
      ["B", ["shared"]], ["A", ["shared", "only-a"]], ["C", []],
      ["未知組員", ["unknown"]], ["未指派", ["unassigned"]],
    ]);
    expect(people.map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
  it("keeps all members visible when no task exists", () => {
    const people = [{ id: "a", displayName: "A" }];
    expect(groupMilestoneTasks([], people)).toEqual([
      { key: "member:a", label: "A", member: people[0], tasks: [] },
    ]);
  });
});
