import { describe, expect, it, vi } from "vitest";

import {
  IGNORE_SPEAKER,
  buildMockTranscriptTasks,
  buildSpeakerMapping,
  clearSpeakerSession,
  createDemoImport,
  createSpeakerSession,
  isValidMeetingDate,
  readDemoTranscriptTasks,
  readSpeakerSession,
  sanitizeSpeakerChoices,
  speakerSessionKey,
  submitSpeakerMapping,
  writeDemoTranscriptTasks,
  writeSpeakerSession,
  type SpeakerStorage,
} from "@/components/division/speaker-mapping";

import { DraftTask } from "@/lib/schemas/division";
import { parseTxt } from "@/lib/transcript/parse-txt";
import { validateDivision } from "@/lib/rules/validate-division";

import mockMembers from "@/mocks/members.json";

// ======================================================
// 測試資料
// ======================================================

const members = mockMembers.members;

const IMPORT_ID = "11111111-1111-4111-8111-111111111111";

const PROJECT_ID = "22222222-2222-4222-8222-222222222222";

const DRAFT_ID = "33333333-3333-4333-8333-333333333333";

const OTHER_ID = "44444444-4444-8444-8444-444444444444";

const metadata = {
  fileName: "meeting.txt",
  format: "standard" as const,
  dropped: 0,
};

// ======================================================
// 模擬 sessionStorage
// ======================================================

function createStorage(): SpeakerStorage {
  const values = new Map<string, string>();

  return {
    getItem: (key) => values.get(key) ?? null,

    setItem: (key, value) => {
      values.set(key, value);
    },

    removeItem: (key) => {
      values.delete(key);
    },
  };
}

// ======================================================
// 建立測試用逐字稿
// ======================================================

function fixture() {
  const result = parseTxt(
    [
      "# 2026-11-29 小組討論",
      "13:05 品妤：我負責整理資料",
      "13:06 柏翰：我負責修改流程圖",
      "13:07 助教：記得確認時間",
    ].join("\n"),
  );

  if (!result.ok) {
    throw new Error("測試逐字稿解析失敗。");
  }

  return createSpeakerSession(
    PROJECT_ID,
    metadata,
    createDemoImport(result.transcript, members, IMPORT_ID),
  );
}

function confirmedFixture() {
  return {
    ...fixture(),

    choices: [members[0]!.id, members[1]!.id, IGNORE_SPEAKER],
  };
}

// ======================================================
// 模擬正式 API 回傳草稿
// ======================================================

function mockDraft() {
  const input = buildSpeakerMapping(confirmedFixture(), members);

  return {
    draft: {
      id: DRAFT_ID,
      projectId: PROJECT_ID,
      version: 1,
      source: "txt",
      importId: IMPORT_ID,
      status: "draft",
      tasks: buildMockTranscriptTasks(input),
      openQuestions: [],
    },

    warnings: [],
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,

    headers: {
      "Content-Type": "application/json",
    },
  });
}

// ======================================================
// A. 發言者配對與日期驗證：15 項
// ======================================================

describe("STEP 16：發言者配對及日期", () => {
  it("A01：使用 D 的 matchSpeakers 自動配對", () => {
    const session = fixture();

    expect(session.choices).toEqual([members[0]!.id, members[1]!.id, ""]);

    expect(session.importResult.speakers[0]?.matchedBy).toBe("exact");
  });

  it("A02：未配對者不會直接標記為非組員", () => {
    const session = fixture();

    expect(session.choices[2]).toBe("");
  });

  it("A03：沿用已確認為非組員的 alias", () => {
    const original = fixture();

    const result = {
      ...original.importResult,

      speakers: original.importResult.speakers.map((speaker) =>
        speaker.speakerRaw === "助教"
          ? {
              ...speaker,
              suggestedMemberId: null,
              matchedBy: "alias" as const,
            }
          : speaker,
      ),
    };

    const session = createSpeakerSession(PROJECT_ID, metadata, result);

    expect(session.choices[2]).toBe(IGNORE_SPEAKER);
  });

  it("A04：接受有效日期及閏年日期", () => {
    expect(isValidMeetingDate("2026-11-29")).toBe(true);

    expect(isValidMeetingDate("2028-02-29")).toBe(true);
  });

  it.each(["", "2026-02-30", "2026-13-01", "2026-2-1"])("A05-A08：拒絕無效日期 %s", (date) => {
    expect(isValidMeetingDate(date)).toBe(false);
  });

  it("A09：有未確認發言者時不能送出", () => {
    expect(() => buildSpeakerMapping(fixture(), members)).toThrow("助教");
  });

  it("A10：未填寫討論日期時不能送出", () => {
    const session = {
      ...confirmedFixture(),
      meetingDate: "",
    };

    expect(() => buildSpeakerMapping(session, members)).toThrow("討論日期");
  });

  it("A11：拒絕不存在的組員", () => {
    const session = confirmedFixture();

    session.choices[0] = OTHER_ID;

    expect(() => buildSpeakerMapping(session, members)).toThrow("組員不存在");
  });

  it("A12：移除已不在組員名單中的配對", () => {
    const session = confirmedFixture();

    const sanitized = sanitizeSpeakerChoices(
      session,

      members.filter((member) => member.id !== members[0]!.id),
    );

    expect(sanitized.choices[0]).toBe("");

    expect(sanitized.choices[2]).toBe(IGNORE_SPEAKER);
  });

  it("A13：非組員轉換為 API 的 null", () => {
    const input = buildSpeakerMapping(confirmedFixture(), members);

    expect(input.mappings[2]).toEqual({
      speakerRaw: "助教",
      memberId: null,
    });
  });

  it("A14：允許不同暱稱人工對應同一組員", () => {
    const session = confirmedFixture();

    session.choices[1] = members[0]!.id;

    const input = buildSpeakerMapping(session, members);

    expect(input.mappings[0]?.memberId).toBe(input.mappings[1]?.memberId);
  });

  it("A15：拒絕不完整的發言者對應資料", () => {
    const session = {
      ...confirmedFixture(),
      choices: [],
    };

    expect(() => buildSpeakerMapping(session, members)).toThrow("資料不完整");
  });
});

// ======================================================
// B. 工作階段暫存：9 項
// ======================================================

describe("STEP 16：工作階段暫存", () => {
  it("B01：保留摘要、日期及對應結果", () => {
    const storage = createStorage();

    const session = confirmedFixture();

    writeSpeakerSession(session, storage);

    expect(readSpeakerSession(PROJECT_ID, IMPORT_ID, storage)).toEqual(session);
  });

  it("B02：不保存原始聊天訊息", () => {
    const storage = createStorage();

    writeSpeakerSession(fixture(), storage);

    const raw = storage.getItem(speakerSessionKey(PROJECT_ID));

    expect(raw).not.toBeNull();

    expect(raw).not.toContain("我負責整理資料");

    expect(raw).not.toContain("我負責修改流程圖");

    expect(raw).not.toContain("記得確認時間");
  });

  it("B03：拒絕不同的 importId", () => {
    const storage = createStorage();

    writeSpeakerSession(fixture(), storage);

    expect(() => readSpeakerSession(PROJECT_ID, OTHER_ID, storage)).toThrow("匯入編號不一致");
  });

  it("B04：不同專題使用不同儲存區域", () => {
    const storage = createStorage();

    writeSpeakerSession(fixture(), storage);

    expect(() => readSpeakerSession(OTHER_ID, undefined, storage)).toThrow("找不到匯入資料");
  });

  it("B05：不存在的資料會回報錯誤", () => {
    const storage = createStorage();

    expect(() => readSpeakerSession(PROJECT_ID, undefined, storage)).toThrow("找不到匯入資料");
  });

  it("B06：損毀的儲存資料會回報錯誤", () => {
    const storage = createStorage();

    storage.setItem(speakerSessionKey(PROJECT_ID), "{invalid-json");

    expect(() => readSpeakerSession(PROJECT_ID, undefined, storage)).toThrow("格式不正確");
  });

  it("B07：可以清除匯入續接資料", () => {
    const storage = createStorage();

    writeSpeakerSession(fixture(), storage);

    clearSpeakerSession(PROJECT_ID, storage);

    expect(storage.getItem(speakerSessionKey(PROJECT_ID))).toBeNull();
  });

  it("B08：保留已產生的草稿 ID", () => {
    const storage = createStorage();

    const session = {
      ...confirmedFixture(),
      draftId: DRAFT_ID,
    };

    writeSpeakerSession(session, storage);

    expect(readSpeakerSession(PROJECT_ID, IMPORT_ID, storage).draftId).toBe(DRAFT_ID);
  });

  it("B09：重新匯入會更新目前專題的續接資料", () => {
    const storage = createStorage();

    const first = confirmedFixture();

    writeSpeakerSession(first, storage);

    const second = createSpeakerSession(
      PROJECT_ID,
      {
        ...metadata,
        fileName: "new-meeting.txt",
      },
      {
        ...first.importResult,
        importId: OTHER_ID,
      },
    );

    writeSpeakerSession(second, storage);

    const restored = readSpeakerSession(PROJECT_ID, OTHER_ID, storage);

    expect(restored.fileName).toBe("new-meeting.txt");

    expect(restored.choices[2]).toBe("");

    expect(restored.draftId).toBeNull();

    expect(() => readSpeakerSession(PROJECT_ID, IMPORT_ID, storage)).toThrow("匯入編號不一致");
  });
});

// ======================================================
// C. Mock 逐字稿草稿：8 項
// ======================================================

describe("STEP 16：Mock 逐字稿草稿", () => {
  function createTasks() {
    return buildMockTranscriptTasks(buildSpeakerMapping(confirmedFixture(), members));
  }

  it("C01：產生符合 DraftTask schema 的任務", () => {
    const tasks = createTasks();

    expect(tasks).toHaveLength(3);

    expect(DraftTask.array().safeParse(tasks).success).toBe(true);

    expect(tasks.flatMap((task) => task.assignees)).toEqual([
      {
        memberId: members[0]!.id,
        part: null,
      },
      {
        memberId: members[1]!.id,
        part: null,
      },
    ]);
  });

  it("C02：非組員不會成為模擬任務負責人", () => {
    const tasks = createTasks();

    expect(tasks.some((task) => task.title.includes("助教"))).toBe(false);
  });

  it("C03：所有發言者皆為非組員時保留未指派任務", () => {
    const session = confirmedFixture();

    session.choices = session.choices.map(() => IGNORE_SPEAKER);

    const input = buildSpeakerMapping(session, members);

    const tasks = buildMockTranscriptTasks(input);

    expect(tasks).toHaveLength(1);

    expect(tasks[0]?.assignees).toEqual([]);
  });

  it("C04：Mock 草稿觸發 D 的分工警告", () => {
    const tasks = createTasks();

    const warnings = validateDivision({
      tasks,
      members,
      finalDeadline: "2026-12-20",
      today: "2026-11-29",
    });

    const codes = warnings.map((warning) => warning.code);

    expect(codes).toContain("MEMBER_NO_TASK");

    expect(codes).toContain("TASK_NO_ASSIGNEE");

    expect(codes).toContain("DEADLINE_MISSING");
  });

  it("C05：Mock 草稿可以儲存及重新讀取", () => {
    const storage = createStorage();

    const tasks = createTasks();

    writeDemoTranscriptTasks(IMPORT_ID, tasks, storage);

    expect(readDemoTranscriptTasks(IMPORT_ID, storage)).toEqual(tasks);
  });

  it("C06：不同匯入草稿不會互相覆蓋", () => {
    const storage = createStorage();

    const tasks = createTasks();

    const otherTasks = tasks.map((task) => ({
      ...task,
      title: `另一份 ${task.title}`,
    }));

    writeDemoTranscriptTasks(IMPORT_ID, tasks, storage);

    writeDemoTranscriptTasks(OTHER_ID, otherTasks, storage);

    expect(readDemoTranscriptTasks(IMPORT_ID, storage)).toEqual(tasks);

    expect(readDemoTranscriptTasks(OTHER_ID, storage)).toEqual(otherTasks);
  });

  it("C07：逐字稿草稿不覆蓋手動分工", () => {
    const storage = createStorage();

    const manualKey = "g4-app:demo:manual-tasks";

    storage.setItem(manualKey, "manual-data");

    writeDemoTranscriptTasks(IMPORT_ID, createTasks(), storage);

    expect(storage.getItem(manualKey)).toBe("manual-data");
  });

  it("C08：拒絕空白的 Mock 草稿", () => {
    const storage = createStorage();

    expect(() => writeDemoTranscriptTasks(IMPORT_ID, [], storage)).toThrow();
  });
});

// ======================================================
// D. 正式 API 呼叫契約：10 項
//
// 使用 vi.fn 模擬 HTTP 回應。
// 不實際呼叫 Supabase 或 LLM。
// ======================================================

describe("STEP 16：正式 API 呼叫契約", () => {
  function input() {
    return buildSpeakerMapping(confirmedFixture(), members);
  }

  it("D01：先 PUT speakers，再 POST extract", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse(mockDraft(), 201));

    const result = await submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher);

    expect(fetcher).toHaveBeenCalledTimes(2);

    expect(fetcher).toHaveBeenNthCalledWith(1, `/api/imports/${IMPORT_ID}/speakers`, {
      method: "PUT",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(input()),
    });

    expect(fetcher).toHaveBeenNthCalledWith(2, `/api/imports/${IMPORT_ID}/extract`, {
      method: "POST",
    });

    expect(result.draft.id).toBe(DRAFT_ID);
  });

  it("D02：PUT 回傳 501 時不繼續抽取", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({}, 501));

    await expect(submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher)).rejects.toThrow(
      "API 尚未完成",
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("D03：PUT 失敗時顯示 API 錯誤", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "NOT_MEMBER",
            message: "你不是這個專題的組員。",
          },
        },
        403,
      ),
    );

    await expect(submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher)).rejects.toThrow(
      "你不是這個專題的組員",
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("D04：AI 抽取失敗時提示手動分工備案", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              code: "LLM_FAILED",
              message: "抽取失敗",
            },
          },
          502,
        ),
      );

    await expect(submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher)).rejects.toThrow(
      "改用手動輸入分工",
    );
  });

  it("D05：PUT 回傳錯誤格式時停止抽取", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ ok: false }));

    await expect(submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher)).rejects.toThrow(
      "回傳格式不正確",
    );

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("D06：拒絕無效的 AI 草稿", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ invalid: true }));

    await expect(submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher)).rejects.toThrow(
      "分工草稿格式不正確",
    );
  });

  it("D07：拒絕屬於不同專題的草稿", async () => {
    const response = mockDraft();

    response.draft.projectId = OTHER_ID;

    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse(response));

    await expect(submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher)).rejects.toThrow(
      "匯入資料不一致",
    );
  });

  it("D08：網路錯誤不會被當成成功", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("network error"));

    await expect(submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher)).rejects.toThrow(
      "網路連線失敗",
    );
  });

  it("D09：非 JSON 回應顯示格式錯誤", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response("not json", {
        status: 200,
      }),
    );

    await expect(submitSpeakerMapping(PROJECT_ID, IMPORT_ID, input(), fetcher)).rejects.toThrow(
      "伺服器回傳格式不正確",
    );
  });

  it("D10：無效日期不會發送 API 請求", async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(
      submitSpeakerMapping(
        PROJECT_ID,
        IMPORT_ID,
        {
          ...input(),
          meetingDate: "2026-02-30",
        },
        fetcher,
      ),
    ).rejects.toThrow("討論日期");

    expect(fetcher).not.toHaveBeenCalled();
  });
});
