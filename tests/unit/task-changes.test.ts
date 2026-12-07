// owner：D（最新動態：通知寫出跟你有關的部分）
import { describe, expect, it } from "vitest";
import {
  divisionBody,
  milestoneBody,
  myTaskChanges,
  titleList,
  type Assignments,
  type TaskBrief,
} from "@/lib/notifications/task-changes";

const t = (title: string, deadline = "2026-12-20"): TaskBrief => ({ title, deadline });
const of = (entries: Record<string, Record<string, TaskBrief>>): Assignments =>
  new Map(Object.entries(entries).map(([m, tasks]) => [m, new Map(Object.entries(tasks))]));

describe("myTaskChanges", () => {
  it("finds added, removed and moved tasks by task id", () => {
    const before = of({ me: { a: t("A"), b: t("B"), c: t("C") } });
    const after = of({ me: { a: t("A"), c: t("C", "2026-12-10"), d: t("D") } });
    expect(myTaskChanges(before, after, "me")).toEqual({
      added: [t("D")],
      removed: [t("B")],
      moved: [t("C", "2026-12-10")],
      total: 3,
    });
    expect(myTaskChanges(before, after, "nobody")).toEqual({
      added: [],
      removed: [],
      moved: [],
      total: 0,
    });
  });
});

describe("divisionBody", () => {
  const before = of({ me: { a: t("A") }, kept: { k: t("K") } });
  const after = of({ me: { a: t("A"), n1: t("寫腳本"), n2: t("剪片") }, kept: { k: t("K") } });
  it("tells each member what changed for them", () => {
    expect(divisionBody(myTaskChanges(before, after, "me"))).toBe(
      "你有 2 項新任務：「寫腳本」「剪片」。",
    );
    expect(divisionBody(myTaskChanges(before, after, "kept"))).toBe("你負責的 1 項任務沒有變動。");
    expect(divisionBody(myTaskChanges(before, after, "other"))).toBe("這次沒有分配給你的任務。");
    expect(divisionBody(myTaskChanges(after, before, "me"))).toBe("你不再負責「寫腳本」「剪片」。");
  });
  it("combines several changes", () => {
    const b = of({ me: { a: t("A"), x: t("X") } });
    const a = of({ me: { a: t("A", "2026-12-15"), y: t("Y") } });
    expect(divisionBody(myTaskChanges(b, a, "me"))).toBe(
      "你有 1 項新任務：「Y」；你不再負責「X」；「A」截止日改成 12/15。",
    );
  });
});

describe("milestoneBody", () => {
  const before = of({ me: { a: t("A"), b: t("B") }, other: { c: t("C", "2026-12-05") } });
  const after = of({
    me: { a: t("A", "2026-12-10"), b: t("B", "2026-12-10") },
    other: { c: t("C", "2026-12-05") },
  });
  it("affected members see their own tasks; others see the general text", () => {
    expect(
      milestoneBody(myTaskChanges(before, after, "me"), "期間改為 2026-12-01 ～ 2026-12-10"),
    ).toBe("你負責的「A」「B」截止日改成 12/10。期間改為 2026-12-01 ～ 2026-12-10");
    expect(milestoneBody(myTaskChanges(before, after, "other"), "名稱改為「期中」")).toBe(
      "名稱改為「期中」",
    );
    expect(milestoneBody(myTaskChanges(before, after, "other"), null)).toBeNull();
  });
});

describe("titleList", () => {
  it("shows at most three titles", () => {
    expect(titleList(["1", "2", "3", "4", "5"].map((x) => t(x)))).toBe("「1」「2」「3」等 5 項");
  });
});
