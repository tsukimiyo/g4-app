// owner：E
import { describe, expect, it } from "vitest";
import { applyContributionRevision, buildContributionList } from "@/lib/agent/contribution-list";
import type { LlmContributionRevision } from "@/lib/agent/schemas/contribution-revision";
import type { ContributionItem } from "@/lib/schemas/week3-contribution-review";

const A = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const B = "0b7e4c1d-2f3a-4b5c-9d6e-1f2a3b4c5d6e";
const C = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const person = (memberId: string, part: string | null = null) => ({ memberId, part });
const keys = () => {
  let n = 0;
  return () => `k${++n}`;
};

describe("buildContributionList", () => {
  it("任務變成負責；完工紀錄併進同一項，被改派走的人也保留", () => {
    const items = buildContributionList(
      [
        { taskId: "t1", title: "簡報", progress: 100, assignees: [person(A, "排版")] },
        { taskId: "t2", title: "影片", progress: 50, assignees: [person(B)] },
        { taskId: "t3", title: "沒人", progress: 0, assignees: [] },
      ],
      [
        { memberId: A, kind: "owner", content: "任務回報完工：簡報", taskId: "t1" },
        { memberId: C, kind: "owner", content: "任務回報完工：簡報", taskId: "t1" },
        { memberId: C, kind: "owner", content: "任務回報完工：問卷", taskId: "old" },
      ],
      new Map([["old", "問卷"]]),
      keys(),
    );
    expect(items.map((i) => [i.title, i.done, i.people])).toEqual([
      ["簡報", true, [person(A, "排版"), person(C)]],
      ["影片", false, [person(B)]],
      ["問卷", true, [person(C)]],
    ]);
  });

  it("幫忙、協調用任務名稱；同一種同一個任務合成一項", () => {
    const items = buildContributionList(
      [],
      [
        { memberId: A, kind: "help", content: "接受協助", taskId: "t1" },
        { memberId: B, kind: "help", content: "接受協助", taskId: "t1" },
        { memberId: A, kind: "coordination", content: "出面協調事件", taskId: null },
      ],
      new Map([["t1", "簡報"]]),
      keys(),
    );
    expect(items.map((i) => [i.kind, i.title, i.people.length])).toEqual([
      ["help", "簡報", 2],
      ["coordination", "出面協調事件", 1],
    ]);
  });

  it("接受求助被加進共同負責的人只列在幫忙（12/19 Q9）", () => {
    const items = buildContributionList(
      [{ taskId: "t1", title: "簡報", progress: 50, assignees: [person(A), person(B)] }],
      [{ memberId: B, kind: "help", content: "接受協助", taskId: "t1" }],
      new Map([["t1", "簡報"]]),
      keys(),
    );
    expect(items.map((i) => [i.kind, i.people])).toEqual([
      ["owner", [person(A)]],
      ["help", [person(B)]],
    ]);
  });
});

describe("applyContributionRevision", () => {
  const item = (o: Partial<ContributionItem> = {}): ContributionItem => ({
    key: "slides",
    kind: "owner",
    title: "簡報",
    taskId: "t1",
    done: true,
    people: [person(A), person(B)],
    ...o,
  });
  const update = (o: Partial<LlmContributionRevision["updates"][number]> = {}) => ({
    key: "slides",
    title: null,
    addPeople: [],
    removeMemberIds: [],
    evidence: [0],
    ...o,
  });
  // #0 A、#1 B、#2 C、#3 非組員
  const apply = (output: Partial<LlmContributionRevision>, items = [item()]) =>
    applyContributionRevision(
      { items, openQuestions: [] },
      { newItems: [], updates: [], openQuestions: [], ...output },
      {
        members: [
          { id: A, name: "品妤" },
          { id: B, name: "柏翰" },
          { id: C, name: "詩涵" },
        ],
        messages: [A, B, C, null].map((memberId, idx) => ({ idx, memberId })),
        newKey: keys(),
      },
    );

  it("加人、改負責的部分；沒提到的人與項目不動", () => {
    const other = item({ key: "video", title: "影片" });
    const r = apply({ updates: [update({ addPeople: [person(C), person(A, "排版")] })] }, [
      item(),
      other,
    ]);
    expect(r.items[0]!.people).toEqual([person(A, "排版"), person(B), person(C)]);
    expect(r.items[1]).toEqual(other);
    expect(r.changedKeys).toEqual(["slides"]);
  });

  it("沒有組員訊息當依據、key 不存在、不在名單上的人都不套用", () => {
    const r = apply({
      updates: [
        update({ addPeople: [person(C)], evidence: [3, 99] }),
        update({ key: "none", addPeople: [person(C)] }),
        update({ addPeople: [person("外人")] }),
      ],
      newItems: [
        { kind: "owner", title: "海報", people: [person(C)], evidence: [] },
        { kind: "owner", title: "海報", people: [person("外人")], evidence: [0] },
      ],
    });
    expect(r.items).toEqual([item()]);
    expect([...r.changedKeys, ...r.addedKeys, ...r.removedKeys]).toEqual([]);
  });

  it("一個人不能單方面拿掉別人，改成待確認問題", () => {
    const r = apply({ updates: [update({ removeMemberIds: [B], evidence: [0] })] });
    expect(r.items).toEqual([item()]);
    expect(r.openQuestions).toEqual(["要把柏翰從「簡報」拿掉嗎？"]);
  });

  it("本人承認或兩位組員同意才拿掉", () => {
    for (const evidence of [[1], [0, 2]]) {
      const r = apply({ updates: [update({ removeMemberIds: [B], evidence })] });
      expect(r.items[0]!.people).toEqual([person(A)]);
      expect(r.openQuestions).toEqual([]);
    }
  });

  it("人都拿掉的項目刪除", () => {
    const r = apply({ updates: [update({ removeMemberIds: [A, B], evidence: [0, 1] })] });
    expect(r.items).toEqual([]);
    expect(r.removedKeys).toEqual(["slides"]);
  });

  it("新項目接在最後；同種同名的併進現有項目", () => {
    const r = apply({
      newItems: [
        { kind: "owner", title: " 簡報 ", people: [person(C)], evidence: [2] },
        { kind: "help", title: "簡報", people: [person(C)], evidence: [2] },
      ],
    });
    expect(r.items.map((i) => [i.kind, i.title, i.people.length])).toEqual([
      ["owner", "簡報", 3],
      ["help", "簡報", 1],
    ]);
    expect(r.changedKeys).toEqual(["slides"]);
    expect(r.addedKeys).toEqual(["k1"]);
  });

  it("不改動傳入的清單", () => {
    const items = [item()];
    apply({ updates: [update({ addPeople: [person(C)] })] }, items);
    expect(items).toEqual([item()]);
  });
});
