// owner：D
import { describe, expect, it } from "vitest";
import { entryText, personGroups } from "@/lib/contrib/contribution-groups";
import type { ContributionItem } from "@/lib/schemas/week3-contribution-review";

const A = "a";
const B = "b";
const names = new Map([
  [A, "小明"],
  [B, "小華"],
]);
const item = (over: Partial<ContributionItem>): ContributionItem => ({
  key: over.key ?? over.title ?? "k",
  kind: "owner",
  title: "任務",
  taskId: null,
  done: true,
  people: [{ memberId: A, part: null }],
  ...over,
});
const milestones = {
  milestones: [
    { id: "00000000-0000-4000-8000-000000000001", name: "期中" },
    { id: "00000000-0000-4000-8000-000000000002", name: "期末" },
  ],
  taskMilestones: {
    t1: "00000000-0000-4000-8000-000000000001",
    t2: "00000000-0000-4000-8000-000000000002",
  },
};

describe("personGroups", () => {
  it("依里程碑分組，順序照里程碑；沒有里程碑的放「其他」", () => {
    const groups = personGroups(
      [
        item({ title: "討論新增", taskId: null }),
        item({ title: "做簡報", taskId: "t2" }),
        item({ title: "訪談", taskId: "t1" }),
      ],
      A,
      names,
      milestones,
    );
    expect(groups.map((g) => [g.name, g.entries.map((e) => e.title)])).toEqual([
      ["期中", ["訪談"]],
      ["期末", ["做簡報"]],
      ["其他", ["討論新增"]],
    ]);
  });
  it("幫忙的任務只寫幫忙，不重複寫成負責（Q9）", () => {
    const groups = personGroups(
      [
        item({ key: "o", title: "訪談", taskId: "t1", people: [{ memberId: A, part: null }, { memberId: B, part: null }] }),
        item({ key: "h", kind: "help", title: "訪談", taskId: "t1", people: [{ memberId: B, part: null }] }),
      ],
      B,
      names,
      milestones,
    );
    expect(groups[0].entries.map(entryText)).toEqual(["幫忙「訪談」"]);
    // 原本的負責人照常顯示，附上一起做的人
    const mine = personGroups(
      [item({ key: "o", title: "訪談", taskId: "t1", people: [{ memberId: A, part: "逐字稿" }, { memberId: B, part: null }] })],
      A,
      names,
      milestones,
    );
    expect(mine[0].entries[0]).toMatchObject({ part: "逐字稿", partners: ["小華"] });
    expect(entryText(mine[0].entries[0])).toBe("訪談・逐字稿");
  });
  it("負責的在前，幫忙、接手、協調在後", () => {
    const groups = personGroups(
      [
        item({ key: "c", kind: "coordination", title: "協調事件", taskId: "t1" }),
        item({ key: "o", title: "訪談", taskId: "t1" }),
      ],
      A,
      names,
      milestones,
    );
    expect(groups[0].entries.map(entryText)).toEqual(["訪談", "協調「協調事件」"]);
  });
  it("沒有項目 = 空陣列", () => {
    expect(personGroups([item({})], B, names, milestones)).toEqual([]);
  });
});
