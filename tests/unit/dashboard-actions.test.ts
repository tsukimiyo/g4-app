// owner：D（12/8 個人頁改版）
import { describe, expect, it } from "vitest";
import {
  actionItems,
  dateTimeLabel,
  sectionOrder,
  updateItems,
  type DashboardTask,
} from "@/components/dashboard/dashboard-model";
import type { Notification } from "@/lib/schemas/week2-notifications";
import type { ReviewInbox } from "@/lib/schemas/week2-reviews";

const now = new Date("2026-12-08T04:00:00Z"); // 台北 12/8 12:00
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const task = (o: Partial<DashboardTask>): DashboardTask => ({
  id: id(1),
  title: "任務",
  milestoneId: id(90),
  milestoneName: "期中",
  deadline: "2026-12-20",
  progress: 25,
  reportEveryDays: 7,
  nextReportAt: "2026-12-12T13:00:00Z",
  reportOverdue: false,
  ...o,
});
const note = (o: Partial<Notification>): Notification => ({
  id: id(50),
  projectId: id(70),
  kind: "division_activated",
  title: "小華 更新了「期中」的分工",
  body: null,
  link: "/p/x/milestones/m",
  createdAt: "2026-12-08T02:00:00Z",
  readAt: null,
  ...o,
});
const links = { report: (t: string) => `/report/${t}`, question: (r: string) => `/q/${r}` };
const run = (o: { tasks?: DashboardTask[]; inbox?: ReviewInbox }) =>
  actionItems({ pid: "p", tasks: o.tasks ?? [], inbox: o.inbox, links, now });

describe("dateTimeLabel", () => {
  it("always includes the date (Taipei), marking today and tomorrow", () => {
    expect(dateTimeLabel("2026-12-08T13:00:00Z", now)).toBe("今天 12/8 21:00");
    expect(dateTimeLabel("2026-12-09T13:00:00Z", now)).toBe("明天 12/9 21:00");
    expect(dateTimeLabel("2026-12-11T01:05:00Z", now)).toBe("12/11 09:05");
    expect(dateTimeLabel("2026-12-07T16:30:00Z", now)).toBe("今天 12/8 00:30");
  });
});

describe("actionItems", () => {
  it("nothing to do → empty", () => {
    expect(run({ tasks: [task({})] })).toEqual([]);
  });

  it("orders by urgency: questioned/overdue (red) → due soon (orange) → frequency (blue)", () => {
    const inbox: ReviewInbox = {
      toReview: [],
      questions: [
        {
          reviewId: id(10),
          checkinId: id(11),
          taskTitle: "畫流程圖",
          source: "assigned",
          round: 1,
          question: "進度一樣嗎？",
          reviewedAt: "2026-12-08T01:00:00Z",
          recheckDueAt: "2026-12-10T01:00:00Z",
          rechecked: false,
        },
        {
          reviewId: id(12),
          checkinId: id(13),
          taskTitle: "已重新回報",
          source: "assigned",
          round: 1,
          question: "?",
          reviewedAt: "2026-12-08T01:00:00Z",
          recheckDueAt: "2026-12-10T01:00:00Z",
          rechecked: true,
        },
      ],
    };
    const items = run({
      inbox,
      tasks: [
        task({ id: id(2), title: "逾期回報", reportOverdue: true }),
        task({ id: id(3), title: "快要回報", nextReportAt: "2026-12-08T13:00:00Z" }),
        task({ id: id(4), title: "沒設頻率A", reportEveryDays: null, nextReportAt: null }),
        task({ id: id(5), title: "沒設頻率B", reportEveryDays: null, nextReportAt: null }),
        task({ id: id(6), title: "完工", progress: 100, reportEveryDays: null }),
      ],
    });
    expect(items.map((i) => [i.urgency, i.label, i.title])).toEqual([
      ["danger", "回報已逾期", "逾期回報"],
      ["danger", "受到疑問・請重新回報", "畫流程圖"],
      ["warn", "該回報了", "快要回報"],
      ["info", "設定回報頻率", "「期中」2 項任務還沒設定回報頻率"],
    ]);
    // 每一列都有第三行（期限、時間或補充），不會只有標題
    expect(items.map((i) => i.detail)).toEqual([
      "已逾期 1 分鐘（應於 12/12 21:00 回報）",
      "期限 12/10 09:00",
      "今天 12/8 21:00 回報",
      "設定後才能回報",
    ]);
    expect(items[3]!.href).toBe(`/p/p/milestones/${id(90)}/division/frequency`);
    expect(items.every((i) => !("at" in i) && !i.notificationId)).toBe(true);
  });

  it("the second question is on the event card only, not a personal item", () => {
    const second: ReviewInbox["questions"][number] = {
      reviewId: id(14),
      checkinId: id(15),
      taskTitle: "畫流程圖",
      source: "assigned",
      round: 2,
      question: "還是看不出來",
      reviewedAt: "2026-12-08T01:00:00Z",
      recheckDueAt: null,
      rechecked: false,
    };
    expect(run({ inbox: { toReview: [], questions: [second] }, tasks: [] })).toEqual([]);
    // 組員主動提出的疑問（不是事件）還是要提醒
    expect(
      run({ inbox: { toReview: [], questions: [{ ...second, source: "manual" }] }, tasks: [] }),
    ).toHaveLength(1);
  });

  it("deadline today/tomorrow is orange, past deadline is red — also without a frequency", () => {
    const items = run({
      tasks: [
        task({ id: id(7), title: "明天", deadline: "2026-12-09" }),
        task({ id: id(8), title: "過了", deadline: "2026-12-07" }),
        task({
          id: id(9),
          title: "沒頻率",
          deadline: "2026-12-09",
          reportEveryDays: null,
          nextReportAt: null,
        }),
      ],
    });
    expect(items.map((i) => [i.urgency, i.label, i.title])).toEqual([
      ["danger", "任務截止日已過", "過了"],
      ["warn", "任務明天截止", "明天"],
      ["warn", "任務明天截止", "沒頻率"],
      ["info", "設定回報頻率", "「期中」1 項任務還沒設定回報頻率"],
    ]);
  });
});

describe("updateItems（最新動態）", () => {
  it("keeps unread notices not shown elsewhere, newest first, all gray and dismissible", () => {
    const list = [
      note({ id: id(1), kind: "milestone_updated" }),
      note({ id: id(2), kind: "review_assigned" }),
      note({ id: id(3), kind: "frequency_needed" }),
      note({
        id: id(4),
        kind: "division_activated",
        body: "你有 1 項新任務：「畫流程圖」。",
        createdAt: "2026-12-08T03:00:00Z",
      }),
      note({ id: id(5), kind: "recheck_disputed", readAt: "2026-12-08T00:00:00Z" }),
      note({ id: id(6), kind: "recheck_missed" }), // 由「需要協調」區塊呈現
      note({ id: id(7), kind: "milestone_deleted" }),
    ];
    const items = updateItems("p", list, now);
    expect(items.map((i) => [i.label, i.notificationId])).toEqual([
      ["新分工", id(4)],
      ["Milestone 修改", id(1)],
      ["Milestone 刪除", id(7)],
    ]);
    expect(items.every((i) => i.urgency === "neutral" && i.detail.startsWith("今天 12/8"))).toBe(
      true,
    );
    expect(items[0]!.body).toBe("你有 1 項新任務：「畫流程圖」。");
  });
});

describe("sectionOrder（12/19：有東西的區塊浮上來）", () => {
  it("全部都空：我的任務在最上面", () => {
    expect(sectionOrder({ action: 0, tasks: 0, updates: 0 })).toEqual(["tasks", "action", "updates"]);
  });
  it("只有任務：我的任務在最上面，其他沉下去但還在", () => {
    expect(sectionOrder({ action: 0, tasks: 2, updates: 0 })).toEqual(["tasks", "action", "updates"]);
  });
  it("都有東西：需要處理 → 我的任務 → 其他通知", () => {
    expect(sectionOrder({ action: 1, tasks: 2, updates: 3 })).toEqual(["action", "tasks", "updates"]);
  });
  it("只有其他通知與需要處理：我的任務沉到最下面", () => {
    expect(sectionOrder({ action: 1, tasks: 0, updates: 1 })).toEqual(["action", "updates", "tasks"]);
  });
});
