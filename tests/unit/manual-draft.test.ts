import { describe, expect, it, vi } from "vitest";

import {
  assertUniqueTaskTitle,
  assertUniqueTaskTitles,
  buildManualTask,
  createManualDraft,
  readDemoManualTasks,
  saveManualDraft,
  writeDemoManualTasks,
} from "@/components/division/manual-draft";

import { DraftTask } from "@/lib/schemas/division";
import { validateDivision } from "@/lib/rules/validate-division";

import mockMembersJson from "@/mocks/members.json";

const members = mockMembersJson.members;
const today = "2026-11-29";
const finalDeadline = "2026-12-20";

const memberId = members[0]!.id;
const secondMemberId = members[1]!.id;

const pid = mockMembersJson.projectId;
const did = "c5a99058-80d4-4c9d-9479-f7a561602e8e";

const validInput = {
  title: "錄 demo 影片",
  memberIds: [memberId],
  deadline: "2026-12-04",
};

function makeTask(overrides: Partial<typeof validInput> = {}) {
  return buildManualTask(
    {
      ...validInput,
      ...overrides,
    },
    members,
    finalDeadline,
    today,
    "manual-task-1",
  );
}

function makeResponse(tasks: DraftTask[] = []) {
  return {
    draft: {
      id: did,
      projectId: pid,
      version: 1,
      source: "manual",
      importId: null,
      status: "draft",
      tasks,
      openQuestions: [],
    },
    warnings: [],
  };
}

describe("STEP 15：手動任務驗證", () => {
  it("建立符合共用 Schema 的任務", () => {
    const task = makeTask();

    expect(DraftTask.safeParse(task).success).toBe(true);

    expect(task).toEqual({
      key: "manual-task-1",
      taskId: null,
      title: "錄 demo 影片",
      assignees: [
        {
          memberId,
          part: null,
        },
      ],
      deadline: "2026-12-04",
      deadlineText: null,
      evidence: [],
      confidence: null,
      reportEveryDays: null,
      reportTime: "21:00",
    });
  });

  it("移除任務名稱前後空白", () => {
    expect(
      makeTask({
        title: "  錄 demo 影片  ",
      }).title,
    ).toBe("錄 demo 影片");
  });

  it("拒絕空白任務名稱", () => {
    expect(() =>
      makeTask({
        title: "   ",
      }),
    ).toThrow("任務名稱");
  });

  it("接受剛好 40 字的任務名稱", () => {
    expect(
      makeTask({
        title: "測".repeat(40),
      }).title,
    ).toHaveLength(40);
  });

  it("拒絕超過 40 字的任務名稱", () => {
    expect(() =>
      makeTask({
        title: "測".repeat(41),
      }),
    ).toThrow("40 字");
  });

  it("接受多人共同負責", () => {
    const task = makeTask({
      memberIds: [memberId, secondMemberId],
    });

    expect(task.assignees).toEqual([
      {
        memberId,
        part: null,
      },
      {
        memberId: secondMemberId,
        part: null,
      },
    ]);
  });

  it("拒絕沒有負責人的任務", () => {
    expect(() =>
      makeTask({
        memberIds: [],
      }),
    ).toThrow("至少選擇一位");
  });

  it("拒絕重複指派同一組員", () => {
    expect(() =>
      makeTask({
        memberIds: [memberId, memberId],
      }),
    ).toThrow("不可重複");
  });

  it("拒絕非本專題組員", () => {
    expect(() =>
      makeTask({
        memberIds: ["12345678-1234-4234-8234-123456789abc"],
      }),
    ).toThrow("本專題組員");
  });

  it("拒絕未設定截止日", () => {
    expect(() =>
      makeTask({
        deadline: "",
      }),
    ).toThrow("請設定截止日");
  });

  it("拒絕不正確的日期格式", () => {
    expect(() =>
      makeTask({
        deadline: "2026/12/04",
      }),
    ).toThrow("日期格式");
  });

  it("拒絕不存在的日期", () => {
    expect(() =>
      makeTask({
        deadline: "2026-11-31",
      }),
    ).toThrow("截止日期不存在");
  });

  it("拒絕早於今天的截止日", () => {
    expect(() =>
      makeTask({
        deadline: "2026-11-28",
      }),
    ).toThrow("早於今天");
  });

  it("接受今天作為截止日", () => {
    expect(
      makeTask({
        deadline: today,
      }).deadline,
    ).toBe(today);
  });

  it("接受專題最終截止日", () => {
    expect(
      makeTask({
        deadline: finalDeadline,
      }).deadline,
    ).toBe(finalDeadline);
  });

  it("拒絕超過專題最終截止日", () => {
    expect(() =>
      makeTask({
        deadline: "2026-12-21",
      }),
    ).toThrow("專題最終截止日");
  });

  it("修改任務時保留原本的 key", () => {
    const original = makeTask();

    const updated = buildManualTask(
      {
        ...validInput,
        title: "更新 demo 影片",
      },
      members,
      finalDeadline,
      today,
      original.key,
    );

    expect(updated.key).toBe(original.key);
    expect(updated.title).toBe("更新 demo 影片");
  });

  it("新任務自動產生不同的 key", () => {
    const first = buildManualTask(validInput, members, finalDeadline, today);

    const second = buildManualTask(validInput, members, finalDeadline, today);

    expect(first.key).not.toBe(second.key);
  });
});

describe("STEP 15：重複任務名稱檢查", () => {
  const existingTasks = [
    {
      key: "task-1",
      title: "整理資料",
    },
    {
      key: "task-2",
      title: "更新流程圖",
    },
  ];

  it("允許新增不同名稱的任務", () => {
    expect(() => assertUniqueTaskTitle("錄 demo 影片", existingTasks)).not.toThrow();
  });

  it("拒絕新增相同名稱的任務", () => {
    expect(() => assertUniqueTaskTitle("整理資料", existingTasks)).toThrow("已存在");
  });

  it("去除前後空白後仍能辨識重複名稱", () => {
    expect(() => assertUniqueTaskTitle("  整理資料  ", existingTasks)).toThrow("已存在");
  });

  it("修改任務時允許保留自己的原名稱", () => {
    expect(() => assertUniqueTaskTitle("整理資料", existingTasks, "task-1")).not.toThrow();
  });

  it("拒絕修改成其他任務已使用的名稱", () => {
    expect(() => assertUniqueTaskTitle("更新流程圖", existingTasks, "task-1")).toThrow("已存在");
  });

  it("刪除原任務後可以重新使用相同名稱", () => {
    const remainingTasks = existingTasks.filter((task) => task.key !== "task-1");

    expect(() => assertUniqueTaskTitle("整理資料", remainingTasks)).not.toThrow();
  });

  it("接受沒有重複名稱的完整任務清單", () => {
    expect(() => assertUniqueTaskTitles(existingTasks)).not.toThrow();
  });

  it("拒絕含有重複名稱的完整任務清單", () => {
    expect(() =>
      assertUniqueTaskTitles([
        ...existingTasks,
        {
          key: "task-3",
          title: " 整理資料 ",
        },
      ]),
    ).toThrow("重複");
  });

  it("恢復舊的重複資料後，修正前不可繼續", () => {
    const values = new Map<string, string>();

    const storage = {
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      getItem: (key: string) => values.get(key) ?? null,
    };

    const first = {
      ...makeTask(),
      key: "task-1",
    };

    const second = {
      ...makeTask(),
      key: "task-2",
    };

    writeDemoManualTasks([first, second], storage);

    const restored = readDemoManualTasks(storage);

    expect(restored).toHaveLength(2);

    expect(() => assertUniqueTaskTitles(restored)).toThrow("重複");

    const corrected = restored.map((task) =>
      task.key === "task-2"
        ? {
            ...task,
            title: "製作 prototype",
          }
        : task,
    );

    expect(() => assertUniqueTaskTitles(corrected)).not.toThrow();
  });

  it("重複名稱比對方式與正式 validateDivision 一致", () => {
    const tasks = [
      {
        ...makeTask(),
        key: "task-1",
        title: "Demo",
      },
      {
        ...makeTask(),
        key: "task-2",
        title: " Demo ",
      },
      {
        ...makeTask(),
        key: "task-3",
        title: "demo",
      },
    ];

    const warnings = validateDivision({
      tasks,
      members,
      finalDeadline,
      today,
    }).filter((warning) => warning.code === "DUPLICATE_TITLE");

    expect(warnings).toEqual([
      {
        code: "DUPLICATE_TITLE",
        taskKey: "task-1",
      },
      {
        code: "DUPLICATE_TITLE",
        taskKey: "task-2",
      },
    ]);

    expect(() => assertUniqueTaskTitles(tasks)).toThrow("重複");

    expect(() => assertUniqueTaskTitle("demo", tasks.slice(0, 2))).not.toThrow();

    expect(() => assertUniqueTaskTitles([tasks[0]!, tasks[2]!])).not.toThrow();
  });
});

describe("STEP 15：Mock 資料交接", () => {
  it("暫存並讀回手動輸入任務", () => {
    const values = new Map<string, string>();

    const storage = {
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      getItem: (key: string) => values.get(key) ?? null,
    };

    const tasks = [makeTask()];

    writeDemoManualTasks(tasks, storage);

    expect(readDemoManualTasks(storage)).toEqual(tasks);
  });

  it("拒絕不存在的 Mock 草稿", () => {
    expect(() =>
      readDemoManualTasks({
        getItem: () => null,
      }),
    ).toThrow("找不到手動分工資料");
  });

  it("拒絕空白任務清單", () => {
    expect(() =>
      readDemoManualTasks({
        getItem: () => "[]",
      }),
    ).toThrow("至少建立一項任務");
  });

  it("拒絕損壞的 JSON", () => {
    expect(() =>
      readDemoManualTasks({
        getItem: () => "invalid-json",
      }),
    ).toThrow();
  });

  it("拒絕不符合 Schema 的暫存資料", () => {
    expect(() =>
      readDemoManualTasks({
        getItem: () =>
          JSON.stringify([
            {
              title: "不完整任務",
            },
          ]),
      }),
    ).toThrow();
  });
});

describe("STEP 15：正式草稿 API", () => {
  it("使用 POST 建立空白草稿", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json(makeResponse(), {
        status: 201,
      }),
    );

    const result = await createManualDraft(pid, fetcher);

    expect(result.draft.id).toBe(did);
    expect(result.draft.tasks).toEqual([]);

    expect(fetcher).toHaveBeenCalledWith(`/api/projects/${pid}/drafts`, {
      method: "POST",
    });
  });

  it("使用 PATCH 儲存完整任務清單", async () => {
    const tasks = [makeTask()];

    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(makeResponse(tasks)));

    const result = await saveManualDraft(did, tasks, fetcher);

    expect(result.draft.tasks).toEqual(tasks);

    expect(fetcher).toHaveBeenCalledWith(`/api/drafts/${did}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tasks }),
    });
  });

  it("顯示未登入錯誤", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "請先登入",
          },
        },
        { status: 401 },
      ),
    );

    await expect(createManualDraft(pid, fetcher)).rejects.toThrow("請先登入");
  });

  it("顯示非組員錯誤", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "NOT_MEMBER",
            message: "你不是本專題組員",
          },
        },
        { status: 403 },
      ),
    );

    await expect(createManualDraft(pid, fetcher)).rejects.toThrow("不是本專題組員");
  });

  it("顯示草稿已鎖定錯誤", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "DRAFT_LOCKED",
            message: "草稿已送出，不能編輯",
          },
        },
        { status: 409 },
      ),
    );

    await expect(saveManualDraft(did, [makeTask()], fetcher)).rejects.toThrow("不能編輯");
  });

  it("拒絕不符合共用 Schema 的 API 回應", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        success: true,
      }),
    );

    await expect(createManualDraft(pid, fetcher)).rejects.toThrow("不符合共用資料格式");
  });

  it("處理網路連線失敗", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("Network error"));

    await expect(createManualDraft(pid, fetcher)).rejects.toThrow("網路連線失敗");
  });

  it("處理非 JSON 的伺服器回應", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response("Internal Server Error", {
        status: 500,
      }),
    );

    await expect(createManualDraft(pid, fetcher)).rejects.toThrow("回傳格式不正確");
  });

  it("允許儲存仍有分工警告的草稿", async () => {
    const tasks = [makeTask()];

    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        ...makeResponse(tasks),
        warnings: [
          {
            code: "MEMBER_NO_TASK",
            memberId: secondMemberId,
          },
        ],
      }),
    );

    const result = await saveManualDraft(did, tasks, fetcher);

    expect(result.warnings).toHaveLength(1);
    expect(result.draft.tasks).toEqual(tasks);
  });
});
