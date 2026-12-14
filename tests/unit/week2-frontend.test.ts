// B 的 Week 2 純函式：登入訊息、導覽列、任務分組、聊天訊息合併、貢獻表、時間文字
import { describe, expect, it } from "vitest";
import {
  deadlineLabel,
  deadlineUrgency,
  groupOpenTasks,
  urgentTaskIds,
} from "@/app/tasks/task-groups";
import { mergeLatestPage, mergeMessages, sortChannels } from "@/components/chat/chat-model";
import { buildContributions, reviewedSections } from "@/components/contrib/contrib-model";
import { projectTab } from "@/components/nav/project-tabs";
import { authMessage, isEmail, passwordProblem } from "@/lib/auth/messages";
import { afterLoginPath, safeNext, withNext } from "@/lib/auth/next-path";
import { shortDate, timeLabel } from "@/lib/format-time";
import { mockMyTasks } from "@/lib/mock-week2";
import { projectHues } from "@/lib/project-colors";

describe("登入", () => {
  it("safeNext 只接受站內路徑", () => {
    expect(safeNext("/p/abc?x=1")).toBe("/p/abc?x=1");
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "", null, undefined]) {
      expect(safeNext(bad)).toBe("/");
    }
  });

  it("換頁與登入後都帶著 next", () => {
    expect(withNext("/signup", "/")).toBe("/signup");
    expect(withNext("/signup", "/join/AB?c=1")).toBe("/signup?next=%2Fjoin%2FAB%3Fc%3D1");
    expect(afterLoginPath("/p/1")).toBe("/auth/continue?next=%2Fp%2F1");
  });

  it("檢查 Email 與兩次密碼", () => {
    expect(isEmail(" a@b.edu ")).toBe(true);
    expect(isEmail("a@b")).toBe(false);
    expect(passwordProblem("short", "short")).toContain("至少");
    expect(passwordProblem("longenough", "different1")).toContain("不一樣");
    expect(passwordProblem("longenough", "longenough")).toBeNull();
  });

  it("Supabase 錯誤碼轉中文，不認得的用預設訊息", () => {
    expect(authMessage({ code: "invalid_credentials" }, "預設")).toBe("Email 或密碼不正確");
    expect(authMessage({ code: "toString_unknown" }, "預設")).toBe("預設");
    expect(authMessage(new Error("boom"), "預設")).toBe("預設");
  });
});

describe("projectTab", () => {
  it("分頁第一層顯示導覽列，更深的頁面不顯示", () => {
    expect(projectTab("/p/1/milestones")).toBe("milestones");
    expect(projectTab("/p/1/other/")).toBe("other");
    expect(projectTab("/p/1/contrib")).toBe("other");
    // 12/9：Milestone 詳細頁也顯示導覽列（新增 milestone 的表單不顯示）
    expect(projectTab("/p/1/milestones/2")).toBe("milestones");
    for (const path of [
      "/p/1",
      "/p/1/milestones/new",
      "/p/1/milestones/2/division/edit",
      "/p/1/chat/3",
      "/p/1/invite",
      "/p/1/report",
      "/",
    ]) {
      expect(projectTab(path)).toBeNull();
    }
  });
});

describe("groupOpenTasks", () => {
  it("照專題分組、最近截止在前、不列完工的", () => {
    const [a, b, done] = mockMyTasks;
    const groups = groupOpenTasks([b!, done!, a!]);
    expect(groups.map((g) => g.projectId)).toEqual([a!.projectId, b!.projectId]);
    expect(groups.flatMap((g) => g.tasks.map((t) => t.id))).toEqual([a!.id, b!.id]);
  });
});

describe("截止日的緊急程度", () => {
  it("明天以內紅色、3 天內橘色，其他不標", () => {
    const today = "2026-12-30";
    expect(
      ["2026-12-28", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"].map(
        (d) => [deadlineUrgency(d, today), deadlineLabel(d, today)],
      ),
    ).toEqual([
      ["danger", "已過期 2 天"],
      ["danger", "今天截止"],
      ["danger", "明天截止"],
      ["warn", "剩 2 天"],
      ["warn", "剩 3 天"],
      [null, "截止 1/3"],
    ]);
  });
});

describe("任務一覽的紅點", () => {
  it("紅點只算還沒完工的紅框任務", () => {
    const [base] = mockMyTasks;
    const tasks = [
      { ...base!, id: "late", deadline: "2026-12-01", progress: 50 },
      { ...base!, id: "done", deadline: "2026-12-01", progress: 100 },
      { ...base!, id: "soon", deadline: "2026-12-05", progress: 0 },
    ];
    expect(urgentTaskIds(tasks, "2026-12-03")).toEqual(["late"]);
  });
});

describe("projectHues", () => {
  it("12 個以內不撞色，新增專題不影響舊的", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `project-${i}`);
    const before = projectHues(ids.slice(0, 8));
    const after = projectHues(ids);
    expect(new Set(after.values()).size).toBe(12);
    for (const [id, hue] of before) expect(after.get(id)).toBe(hue);
    expect(projectHues([...ids, "extra"]).size).toBe(13);
  });
});

describe("聊天訊息", () => {
  const msg = (n: number) => ({
    id: `m${n}`,
    senderId: "s",
    content: String(n),
    createdAt: `2026-12-03T10:00:${String(n).padStart(2, "0")}Z`,
  });

  it("去重複並由舊到新排序", () => {
    expect(mergeMessages([msg(1), msg(3)], [msg(3), msg(2)]).map((m) => m.id)).toEqual([
      "m1",
      "m2",
      "m3",
    ]);
  });

  it("和已有的訊息接得上就合併，中間有缺就換成最新一頁", () => {
    const joined = mergeLatestPage([msg(1), msg(2)], [msg(3), msg(2)], 2);
    expect(joined.replaced).toBe(false);
    expect(joined.messages).toHaveLength(3);
    const gap = mergeLatestPage([msg(1), msg(2)], [msg(9), msg(8)], 2);
    expect(gap.replaced).toBe(true);
    expect(gap.messages.map((m) => m.id)).toEqual(["m8", "m9"]);
  });

  it("有新訊息的聊天室排最上面；一樣新時全組在前", () => {
    const room = (id: string, isDefault: boolean, activityAt?: string) => ({
      id,
      name: id,
      isPrivate: false,
      isDefault,
      activityAt,
    });
    expect(sortChannels([room("x", false), room("all", true)]).map((c) => c.id)).toEqual([
      "all",
      "x",
    ]);
    expect(
      sortChannels([
        room("all", true, "2026-12-13T01:00:00Z"),
        room("old", false, "2026-12-12T01:00:00Z"),
        room("new", false, "2026-12-13T02:00:00Z"),
      ]).map((c) => c.id),
    ).toEqual(["new", "all", "old"]);
  });
});

describe("buildContributions", () => {
  it("負責的任務列在一起，多人負責的附上夥伴；我排第一，其他照加入順序", () => {
    const people = ["a", "b", "c"].map((id) => ({ id, displayName: id.toUpperCase(), color: "" }));
    const rows = buildContributions(
      people,
      [
        { title: "單人", assignees: [{ memberId: "b", part: null }] },
        {
          title: "一起",
          assignees: [
            { memberId: "a", part: "剪接" },
            { memberId: "b", part: null },
          ],
        },
      ],
      "b",
    );
    expect(rows.map((r) => r.member.id)).toEqual(["b", "a", "c"]);
    expect(rows[0]!.tasks).toEqual([
      { title: "單人", part: null, partners: [] },
      { title: "一起", part: null, partners: ["A"] },
    ]);
    expect(rows[1]!.tasks).toEqual([{ title: "一起", part: "剪接", partners: ["B"] }]);
    expect(rows[2]!.tasks).toEqual([]);
  });
});

describe("時間文字", () => {
  it("以台北時間判斷是不是今天", () => {
    const now = new Date("2026-12-03T02:00:00Z");
    expect(timeLabel("2026-12-02T16:05:00Z", now)).toBe("00:05");
    expect(timeLabel("2026-12-02T15:59:00Z", now)).toBe("12/2 23:59");
    expect(shortDate("2026-12-03")).toBe("12/3");
  });
});

describe("reviewedSections", () => {
  const item = (key: string, kind: "owner" | "help", title: string, ids: string[]) => ({
    key,
    kind,
    title,
    taskId: null,
    done: true,
    people: ids.map((memberId) => ({ memberId, part: memberId === "a" ? "講稿" : null })),
  });
  const names = new Map([
    ["a", "詩涵"],
    ["b", "品妤"],
  ]);
  it("每人只列自己的項目，依種類分組，附上負責的部分與夥伴", () => {
    const items = [item("1", "help", "影片", ["a"]), item("2", "owner", "簡報", ["b", "a", "x"])];
    expect(reviewedSections(items, "a", names)).toEqual([
      {
        label: "負責",
        entries: [
          { key: "2", title: "簡報", done: true, part: "講稿", partners: ["品妤", "已退出的組員"] },
        ],
      },
      {
        label: "幫忙",
        entries: [{ key: "1", title: "影片", done: true, part: "講稿", partners: [] }],
      },
    ]);
    expect(reviewedSections(items, "c", names)).toEqual([]);
  });
});
