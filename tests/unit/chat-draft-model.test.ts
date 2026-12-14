import { describe, expect, it } from "vitest";
import {
  afterDraftChange,
  channelDraftHistory,
  initialEdits,
  laterOf,
  markConfirmed,
  markerIndex,
  mergeDrafts,
  mergeVisible,
  newMessageCount,
  observeEdits,
  originalValues,
  pickerMilestones,
  reapplyEdits,
  removedTasks,
  sameTasks,
  taskKind,
  type ActiveTask,
} from "@/components/chat/chat-draft-model";
import type { DraftTask } from "@/lib/schemas/division";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const T1 = "33333333-3333-4333-8333-333333333333";
const T2 = "44444444-4444-4444-8444-444444444444";

function task(over: Partial<DraftTask> & { key: string }): DraftTask {
  return {
    taskId: null,
    title: "任務",
    assignees: [],
    deadline: null,
    deadlineText: null,
    evidence: [],
    confidence: "high",
    reportEveryDays: null,
    reportTime: "21:00",
    ...over,
  };
}

const active: ActiveTask[] = [
  { id: T1, title: "prototype 畫面", deadline: "2026-12-10", progress: 50, assigneeIds: [A] },
  { id: T2, title: "說明文字", deadline: "2026-12-10", progress: 25, assigneeIds: [B] },
];
const activeById = new Map(active.map((t) => [t.id, t]));

describe("pickerMilestones", () => {
  it("進行中 → 還沒開始 → 已結束，已結束的標起來", () => {
    const list = pickerMilestones(
      [
        { id: "old", name: "Lo-fi", startDate: "2026-10-27", endDate: "2026-11-03" },
        { id: "later", name: "期末", startDate: "2026-12-15", endDate: "2026-12-20" },
        { id: "now", name: "期末 Demo", startDate: "2026-12-07", endDate: "2026-12-18" },
        { id: "older", name: "Proposal", startDate: "2026-10-01", endDate: "2026-10-10" },
      ],
      "2026-12-12",
    );
    expect(list.map((m) => m.id)).toEqual(["now", "later", "old", "older"]);
    expect(list.map((m) => m.ended)).toEqual([false, false, true, true]);
  });
});

describe("taskKind / removedTasks", () => {
  it("新任務是新增；跟生效版本不同是修改；一樣是 null", () => {
    expect(taskKind(task({ key: "n" }), activeById)).toBe("add");
    const same = task({
      key: "s",
      taskId: T2,
      title: "說明文字",
      deadline: "2026-12-10",
      assignees: [{ memberId: B, part: null }],
    });
    expect(taskKind(same, activeById)).toBeNull();
    expect(taskKind({ ...same, deadline: "2026-12-11" }, activeById)).toBe("edit");
    expect(taskKind({ ...same, assignees: [] }, activeById)).toBe("edit");
  });

  it("負責人順序不同不算修改", () => {
    const t = task({
      key: "x",
      taskId: T1,
      title: "prototype 畫面",
      deadline: "2026-12-10",
      assignees: [
        { memberId: B, part: null },
        { memberId: A, part: null },
      ],
    });
    const two = new Map([[T1, { ...active[0]!, assigneeIds: [A, B] }]]);
    expect(taskKind(t, two)).toBeNull();
  });

  it("originalValues：只放有變的欄位原本的值", () => {
    const t = task({
      key: "o",
      taskId: T1,
      title: "prototype 定稿",
      deadline: "2026-12-10",
      assignees: [{ memberId: B, part: null }],
    });
    expect(originalValues(t, active[0]!)).toEqual({ title: "prototype 畫面", assigneeIds: [A] });
    expect(originalValues({ ...t, deadline: null }, active[0]!).deadline).toBe("2026-12-10");
  });

  it("草稿裡沒有的生效任務會被刪除", () => {
    expect(removedTasks([task({ key: "k", taskId: T1 })], active).map((t) => t.id)).toEqual([T2]);
  });
});

describe("mergeVisible", () => {
  const full = [task({ key: "a" }), task({ key: "b" }), task({ key: "c" })];
  it("只改顯示的子集合，其他任務與順序不變", () => {
    const next = mergeVisible(full, new Set(["b"]), [task({ key: "b", title: "改過" })]);
    expect(next.map((t) => [t.key, t.title])).toEqual([
      ["a", "任務"],
      ["b", "改過"],
      ["c", "任務"],
    ]);
  });
  it("子集合刪掉的就刪掉；多出來的接在最後", () => {
    const next = mergeVisible(full, new Set(["a", "b"]), [task({ key: "b" }), task({ key: "z" })]);
    expect(next.map((t) => t.key)).toEqual(["b", "c", "z"]);
  });
});

describe("mergeDrafts（兩個人同時改）", () => {
  const who = (...ids: string[]) => ids.map((memberId) => ({ memberId, part: null }));
  const base = [task({ key: "a", assignees: who(A) }), task({ key: "b" })];

  it("同一項任務改不同欄位，兩邊都留下", () => {
    const mine = [{ ...base[0]!, deadline: "2026-12-18" }, base[1]!];
    const theirs = [{ ...base[0]!, title: "新名稱" }, base[1]!];
    const [merged] = mergeDrafts(base, mine, theirs);
    expect(merged).toMatchObject({ title: "新名稱", deadline: "2026-12-18" });
  });
  it("同一個欄位都改，用後存的（我的）", () => {
    const mine = [{ ...base[0]!, title: "我的" }, base[1]!];
    const theirs = [{ ...base[0]!, title: "對方的" }, base[1]!];
    expect(mergeDrafts(base, mine, theirs)[0]!.title).toBe("我的");
  });
  it("我沒改的就跟著對方", () => {
    const theirs = [{ ...base[0]!, deadline: "2026-12-20" }, base[1]!, task({ key: "c" })];
    expect(mergeDrafts(base, base, theirs)).toEqual(theirs);
  });
  it("同時各加一位負責人，兩位都在；拿掉的也算數", () => {
    const mine = [{ ...base[0]!, assignees: who(A, B) }, base[1]!];
    const theirs = [{ ...base[0]!, assignees: who(T1) }, base[1]!];
    expect(mergeDrafts(base, mine, theirs)[0]!.assignees).toEqual(who(T1, B));
  });
  it("我刪的：對方沒動過就刪，對方改過就留著", () => {
    expect(mergeDrafts(base, [base[0]!], base).map((t) => t.key)).toEqual(["a"]);
    const theirs = [base[0]!, { ...base[1]!, title: "對方在改" }];
    expect(mergeDrafts(base, [base[0]!], theirs).map((t) => t.key)).toEqual(["a", "b"]);
  });
  it("對方刪的不加回來", () => {
    const mine = [base[0]!, { ...base[1]!, title: "改到一半" }];
    expect(mergeDrafts(base, mine, [base[0]!]).map((t) => t.key)).toEqual(["a"]);
  });
  it("重試是安全的：我的修改其實已經存進去時，結果不變", () => {
    const mine = [{ ...base[0]!, title: "改過", assignees: who(A, B) }, base[1]!];
    expect(sameTasks(mergeDrafts(base, mine, mine), mine)).toBe(true);
  });
});

describe("markConfirmed / initialEdits / observeEdits / reapplyEdits", () => {
  it("組員改過的任務 confidence 變 null，沒改的不動", () => {
    const before = [task({ key: "a" }), task({ key: "b" })];
    const next = markConfirmed(before, [{ ...before[0]!, deadline: "2026-12-12" }, before[1]!]);
    expect(next[0]!.confidence).toBeNull();
    expect(next[1]).toBe(before[1]);
  });

  it("第一次打開：別人改過的任務，不同於生效版本的欄位都保護；AI 的與空欄位不算", () => {
    const edits = initialEdits(
      [
        task({ key: "ai", title: "AI 建議", deadline: "2026-12-12" }),
        task({ key: "new", title: "人改過", confidence: null }),
        task({
          key: "old",
          taskId: T1,
          title: "prototype 畫面",
          deadline: "2026-12-15",
          confidence: null,
          assignees: [{ memberId: A, part: null }],
        }),
      ],
      activeById,
    );
    expect(edits).toEqual({ new: ["title"], old: ["deadline"] });
  });

  it("其他組員改的欄位也記下來；刪掉的任務不再記", () => {
    const before = [task({ key: "a" }), task({ key: "b" })];
    const edits = observeEdits(before, [{ ...before[0]!, title: "詩涵改的" }], {
      a: ["deadline"],
      b: ["title"],
    });
    expect(edits).toEqual({ a: ["deadline", "title"] });
  });

  it("AI 更新後，組員改過的欄位改回來，其他欄位用 AI 的", () => {
    const mine = [
      task({
        key: "a",
        confidence: null,
        deadline: "2026-12-11",
        deadlineText: null,
        assignees: [],
      }),
    ];
    const ai = [
      task({
        key: "a",
        confidence: null,
        deadline: "2026-12-12",
        deadlineText: "週五前",
        assignees: [{ memberId: A, part: null }],
      }),
      task({ key: "t1", title: "準備期末簡報" }),
    ];
    const merged = reapplyEdits(mine, ai, { a: ["deadline"] });
    expect(merged[0]!.deadline).toBe("2026-12-11");
    expect(merged[0]!.deadlineText).toBeNull();
    expect(merged[0]!.assignees).toEqual([{ memberId: A, part: null }]);
    expect(merged[1]).toBe(ai[1]);
  });

  it("AI 把改過的任務拿掉時不加回來", () => {
    expect(reapplyEdits([task({ key: "a" })], [], { a: ["title"] })).toEqual([]);
  });
});

describe("標記與新訊息數", () => {
  const msgs = [
    { createdAt: "2026-12-12T05:01:00Z" },
    { createdAt: "2026-12-12T05:04:00Z" },
    { createdAt: "2026-12-12T05:06:00Z" },
  ];
  it("標記畫在最後一則 ≤ until 的訊息後面", () => {
    expect(markerIndex(msgs, "2026-12-12T05:04:00Z")).toBe(1);
    expect(markerIndex(msgs, "2026-12-12T13:04:00+08:00")).toBe(1);
    expect(markerIndex(msgs, "2026-12-12T04:00:00Z")).toBe(-1);
  });
  it("新訊息數", () => {
    expect(newMessageCount(msgs, "2026-12-12T05:04:00Z")).toBe(1);
    expect(newMessageCount(msgs, null)).toBe(3);
  });
  it("laterOf", () => {
    expect(laterOf(null, "2026-12-12T05:04:00Z")).toBe("2026-12-12T05:04:00Z");
    expect(laterOf("2026-12-12T05:06:00Z", "2026-12-12T05:04:00Z")).toBe("2026-12-12T05:06:00Z");
  });
});

describe("channelDraftHistory", () => {
  const imports = [
    { id: "i1", milestoneId: "m", until: "2026-12-10T05:00:00Z" },
    { id: "i2", milestoneId: "m", until: "2026-12-11T05:00:00Z" },
    { id: "i3", milestoneId: "m", until: "2026-12-12T05:00:00Z" },
  ];
  it("最新的未送出匯入是 pending；最新送出的是 submitted", () => {
    const h = channelDraftHistory(imports, [
      { importId: "i1", status: "superseded" },
      { importId: "i2", status: "active" },
      { importId: "i3", status: "draft" },
    ]);
    expect(h.pending?.id).toBe("i3");
    expect(h.submitted?.id).toBe("i2");
  });
  it("開著的草稿是從生效版本複製來的（同一份匯入）不算 pending", () => {
    const h = channelDraftHistory(imports, [
      { importId: "i2", status: "active" },
      { importId: "i2", status: "draft" },
    ]);
    expect(h.pending).toBeNull();
    expect(h.submitted?.id).toBe("i2");
  });
  it("草稿已經換成別的匯入：這間的整理結果被取代，不算 pending", () => {
    expect(
      channelDraftHistory(imports, [{ importId: "i1", status: "superseded" }]).pending,
    ).toBeNull();
  });
});

describe("afterDraftChange（有人存檔後要重讀多少）", () => {
  const open = (importId: string | null) => ({ importId, tasks: [] });
  it("同一份整理結果：只換任務", () => {
    expect(afterDraftChange(T1, open(T1))).toBe("tasks");
  });
  it("跟這間聊天室無關的草稿：不用重讀", () => {
    expect(afterDraftChange(null, open(T1))).toBe("none");
  });
  it("被別的匯入取代：重讀整理紀錄", () => {
    expect(afterDraftChange(T1, open(A))).toBe("history");
    expect(afterDraftChange(T1, open(null))).toBe("history");
  });
  it("草稿提交了：全部重讀", () => {
    expect(afterDraftChange(T1, null)).toBe("all");
    expect(afterDraftChange(null, null)).toBe("all");
  });
});
