// owner：D（12/8「需要協調」區塊）
import { describe, expect, it } from "vitest";
import { buildCoordinationEvents, type CoordinationTask } from "@/lib/reviews/coordination";
import { coordinationStage } from "@/components/dashboard/dashboard-model";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date("2026-12-08T04:00:00Z");
const task = (n: number, o: Partial<CoordinationTask> = {}): CoordinationTask => ({
  id: id(n),
  title: `任務${n}`,
  progress: 25,
  milestoneId: id(90),
  milestoneName: "期中",
  assignees: [{ memberId: id(80), displayName: "小華" }],
  ...o,
});
const tasks = new Map([1, 2, 3, 4].map((n) => [id(n), task(n)]));
tasks.set(id(5), task(5, { progress: 100 }));

describe("buildCoordinationEvents", () => {
  it("second-round question → disputed; 12-hour window from the review", () => {
    const [e] = buildCoordinationEvents(
      [
        {
          checkinId: id(11),
          round: 2,
          reviewedAt: "2026-12-08T01:00:00Z",
          recheckDueAt: null,
          taskId: id(1),
        },
      ],
      new Set(),
      tasks,
      now,
    );
    expect(e).toMatchObject({
      key: `disputed:${id(11)}`,
      reason: "disputed",
      taskTitle: "任務1",
      assignees: [{ displayName: "小華" }],
      startedAt: "2026-12-08T01:00:00.000Z",
      deadlineAt: "2026-12-08T13:00:00.000Z",
    });
  });

  it("missed recheck only after the due time and only without a recheck", () => {
    const r = (n: number, due: string) => ({
      checkinId: id(n),
      round: 1,
      reviewedAt: "2026-12-05T00:00:00Z",
      recheckDueAt: due,
      taskId: id(n - 10),
    });
    const events = buildCoordinationEvents(
      [r(12, "2026-12-08T03:00:00Z"), r(13, "2026-12-08T05:00:00Z"), r(14, "2026-12-08T02:00:00Z")],
      new Set([id(14)]),
      tasks,
      now,
    );
    expect(events.map((e) => [e.reason, e.taskId, e.deadlineAt])).toEqual([
      ["missed", id(2), "2026-12-08T15:00:00.000Z"],
    ]);
  });

  it("skips completed or inactive tasks and keeps only the latest event per task", () => {
    const events = buildCoordinationEvents(
      [
        {
          checkinId: id(20),
          round: 2,
          reviewedAt: "2026-12-08T00:00:00Z",
          recheckDueAt: null,
          taskId: id(5),
        },
        {
          checkinId: id(21),
          round: 2,
          reviewedAt: "2026-12-08T00:00:00Z",
          recheckDueAt: null,
          taskId: id(99),
        },
        {
          checkinId: id(22),
          round: 1,
          reviewedAt: null,
          recheckDueAt: "2026-12-07T00:00:00Z",
          taskId: id(3),
        },
        {
          checkinId: id(23),
          round: 2,
          reviewedAt: "2026-12-08T02:00:00Z",
          recheckDueAt: null,
          taskId: id(3),
        },
      ],
      new Set(),
      tasks,
      now,
    );
    expect(events.map((e) => e.key)).toEqual([`disputed:${id(23)}`]);
  });
});

describe("coordinationStage", () => {
  it("counts down, then turns red with elapsed time", () => {
    expect(coordinationStage("2026-12-08T15:42:05Z", now)).toEqual({
      escalated: false,
      label: "剩 11:42:05",
    });
    expect(coordinationStage("2026-12-08T04:00:01Z", now)).toEqual({
      escalated: false,
      label: "剩 0:00:01",
    });
    expect(coordinationStage("2026-12-08T04:00:00Z", now)).toEqual({
      escalated: true,
      label: "已超過 1 分鐘",
    });
    expect(coordinationStage("2026-12-08T03:35:00Z", now)).toEqual({
      escalated: true,
      label: "已超過 25 分鐘",
    });
    expect(coordinationStage("2026-12-08T00:30:00Z", now)).toEqual({
      escalated: true,
      label: "已超過 3 小時",
    });
  });
});

describe("buildCoordinationEvents — report_missed", () => {
  it("adds missed reports and keeps only the latest event per task", () => {
    const events = buildCoordinationEvents(
      [
        {
          checkinId: id(30),
          round: 2,
          reviewedAt: "2026-12-08T02:00:00Z",
          recheckDueAt: null,
          taskId: id(1),
        },
      ],
      new Set(),
      tasks,
      now,
      [
        {
          taskId: id(2),
          key: "report_missed:a",
          reason: "report_missed",
          startedAt: Date.parse("2026-12-08T01:00:00Z"),
        },
        {
          taskId: id(1),
          key: "report_missed:b",
          reason: "report_missed",
          startedAt: Date.parse("2026-12-07T20:00:00Z"),
        },
        {
          taskId: id(5),
          key: "report_missed:c",
          reason: "report_missed",
          startedAt: Date.parse("2026-12-08T01:00:00Z"),
        },
        {
          taskId: id(3),
          key: "deadline_passed:d",
          reason: "deadline_passed",
          startedAt: Date.parse("2026-12-07T16:00:00Z"),
        },
      ],
    );
    expect(events.map((e) => [e.reason, e.taskId, e.deadlineAt])).toEqual([
      ["deadline_passed", id(3), "2026-12-08T04:00:00.000Z"],
      ["report_missed", id(2), "2026-12-08T13:00:00.000Z"],
      ["disputed", id(1), "2026-12-08T14:00:00.000Z"],
    ]);
  });
});
