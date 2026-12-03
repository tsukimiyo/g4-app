import { describe, expect, it } from "vitest";
import { classifyMilestoneWarnings } from "@/components/division/milestone-deadline-warnings";
import type { Week2DraftWarning } from "@/lib/schemas/week2-division";

const task = { key: "key", taskId: "existing", title: "任務", deadline: "2026-11-20" };
const original = { id: "existing", deadline: task.deadline, progress: 100 };
const past: Week2DraftWarning = { code: "DEADLINE_PAST", taskKey: task.key };

describe("milestone historical deadlines", () => {
  it("ignores unchanged completed historical deadlines", () => {
    expect(classifyMilestoneWarnings([task], [original], [past])).toEqual({
      warnings: [],
      overdue: [],
    });
  });
  it("keeps unchanged incomplete overdue tasks as reminders", () => {
    expect(classifyMilestoneWarnings([task], [{ ...original, progress: 50 }], [past])).toEqual({
      warnings: [],
      overdue: [task],
    });
  });
  it("blocks new tasks with past deadlines", () => {
    expect(
      classifyMilestoneWarnings([{ ...task, taskId: null }], [original], [past]).warnings,
    ).toEqual([past]);
  });
  it("blocks changed past deadlines", () => {
    expect(
      classifyMilestoneWarnings([{ ...task, deadline: "2026-11-21" }], [original], [past]).warnings,
    ).toEqual([past]);
  });
  it("does not trust an unknown task ID", () => {
    expect(classifyMilestoneWarnings([task], [], [past]).warnings).toEqual([past]);
  });
  it("preserves other validation warnings", () => {
    const other: Week2DraftWarning = { code: "TASK_NO_ASSIGNEE", taskKey: task.key };
    expect(classifyMilestoneWarnings([task], [original], [past, other]).warnings).toEqual([other]);
  });
});
