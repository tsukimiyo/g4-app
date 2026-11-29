// owner：A（W1）
// STEP 14：逐字稿匯入前端檢查與 API 測試。

import { describe, expect, it, vi } from "vitest";

import {
  MAX_TRANSCRIPT_BYTES,
  validateTranscriptFile,
  inspectTranscriptFile,
  uploadTranscriptFile,
  formatTranscriptError,
} from "@/components/division/import-transcript";

function txt(content: string, name = "transcript.txt"): File {
  return new File([content], name, {
    type: "text/plain",
  });
}

const validContent = [
  "# 2026-11-29 小組討論",
  "13:05 品妤：我負責整理資料",
  "13:06 柏翰：我負責更新流程圖",
].join("\n");

const importResult = {
  importId: "12345678-1234-4234-8234-123456789abc",
  messageCount: 2,
  meetingDate: "2026-11-29",
  speakers: [
    {
      speakerRaw: "品妤",
      suggestedMemberId: null,
      matchedBy: "none",
    },
    {
      speakerRaw: "柏翰",
      suggestedMemberId: null,
      matchedBy: "none",
    },
  ],
};

describe("STEP 14：檔案基本檢查", () => {
  it("接受合法的 .txt 檔案", () => {
    expect(() => validateTranscriptFile(txt(validContent))).not.toThrow();
  });

  it("接受大寫 .TXT 副檔名", () => {
    expect(() => validateTranscriptFile(txt(validContent, "test.TXT"))).not.toThrow();
  });

  it("拒絕 PDF 檔案", () => {
    expect(() => validateTranscriptFile(txt(validContent, "test.pdf"))).toThrow(".txt");
  });

  it("拒絕偽裝成 TXT 的其他副檔名", () => {
    expect(() => validateTranscriptFile(txt(validContent, "test.txt.exe"))).toThrow(".txt");
  });

  it("接受剛好 2 MB 的檔案", () => {
    expect(() =>
      validateTranscriptFile({
        name: "test.txt",
        size: MAX_TRANSCRIPT_BYTES,
      }),
    ).not.toThrow();
  });

  it("拒絕超過 2 MB 的檔案", () => {
    expect(() =>
      validateTranscriptFile({
        name: "test.txt",
        size: MAX_TRANSCRIPT_BYTES + 1,
      }),
    ).toThrow("2 MB");
  });

  it("拒絕 0 Bytes 空檔案", () => {
    expect(() => validateTranscriptFile(txt(""))).toThrow("空");
  });
});

describe("STEP 14：逐字稿本機解析", () => {
  it("成功解析標準格式", async () => {
    const result = await inspectTranscriptFile(txt(validContent));

    expect(result.format).toBe("standard");
    expect(result.dropped).toBe(0);

    expect(result.transcript.meetingDate).toBe("2026-11-29");

    expect(result.transcript.messages).toHaveLength(2);

    expect(result.transcript.speakers).toEqual(["品妤", "柏翰"]);
  });

  it("成功解析 LINE 匯出格式及略過貼圖", async () => {
    const content = [
      "[LINE] 第4組的聊天記錄",
      "儲存日期：2026/11/29 10:00",
      "",
      "2026/11/28（六）",
      "下午1:05\t品妤\t我負責整理資料",
      "13:06\t柏翰\t[貼圖]",
      "2026/11/29（日）",
      "09:00\t柏翰\t我負責更新流程圖",
    ].join("\n");

    const result = await inspectTranscriptFile(txt(content));

    expect(result.format).toBe("line");

    expect(result.transcript.messages).toHaveLength(2);

    expect(result.transcript.messages[0]?.time).toBe("13:05");

    expect(result.transcript.meetingDate).toBe("2026-11-29");

    expect(result.dropped).toBe(0);
  });

  it("沒有討論日期時保留 null", async () => {
    const result = await inspectTranscriptFile(txt("品妤：我負責整理資料"));

    expect(result.transcript.meetingDate).toBeNull();
  });

  it("支援 UTF-8 BOM 與 Windows CRLF", async () => {
    const result = await inspectTranscriptFile(
      txt(
        "\uFEFF# 2026-11-29 討論\r\n" +
          "13:05 品妤：我負責整理資料\r\n" +
          "13:06 柏翰：我負責更新流程圖",
      ),
    );

    expect(result.transcript.messages).toHaveLength(2);
  });

  it("拒絕非 UTF-8 編碼", async () => {
    const file = new File([new Uint8Array([0xff, 0xfe, 0xff])], "invalid.txt");

    await expect(inspectTranscriptFile(file)).rejects.toThrow("UTF-8");
  });

  it("拒絕只有空白的檔案", async () => {
    await expect(inspectTranscriptFile(txt(" \n \t "))).rejects.toThrow("空");
  });

  it("格式錯誤時顯示行號", async () => {
    const file = txt("# 2026-11-29 小組討論\n這一行沒有發言者格式");

    await expect(inspectTranscriptFile(file)).rejects.toThrow("第 2 行");
  });

  it("拒絕完全沒有討論訊息的檔案", async () => {
    await expect(inspectTranscriptFile(txt("# 2026-11-29 小組討論"))).rejects.toThrow(
      "找不到有效的討論訊息",
    );
  });

  it("超過 300 句時僅保留最後 300 句", async () => {
    const messages = Array.from({ length: 305 }, (_, index) => `品妤：第 ${index + 1} 句`);

    const result = await inspectTranscriptFile(txt(messages.join("\n")));

    expect(result.transcript.messages).toHaveLength(300);

    expect(result.dropped).toBe(5);

    expect(result.transcript.messages[0]?.text).toBe("第 6 句");

    expect(result.transcript.messages.at(-1)?.text).toBe("第 305 句");
  });

  it("剛好 300 句時不略過訊息", async () => {
    const messages = Array.from({ length: 300 }, (_, index) => `品妤：第 ${index + 1} 句`);

    const result = await inspectTranscriptFile(txt(messages.join("\n")));

    expect(result.transcript.messages).toHaveLength(300);

    expect(result.dropped).toBe(0);
  });

  it("檔案讀取失敗時顯示中文錯誤", async () => {
    const file = txt(validContent);

    vi.spyOn(file, "arrayBuffer").mockRejectedValueOnce(new Error("read failed"));

    await expect(inspectTranscriptFile(file)).rejects.toThrow("無法讀取檔案");
  });
});

describe("STEP 14：解析錯誤訊息", () => {
  it("顯示發言者名稱過長的行號", () => {
    expect(
      formatTranscriptError({
        line: 3,
        reason: "NAME_TOO_LONG",
        content: "測試內容",
      }),
    ).toContain("第 3 行");
  });

  it("顯示 UTF-8 錯誤提示", () => {
    expect(
      formatTranscriptError({
        line: 1,
        reason: "NOT_UTF8",
        content: "",
      }),
    ).toContain("UTF-8");
  });
});

describe("STEP 14：正式匯入 API 呼叫", () => {
  it("使用 POST 與 multipart file 欄位", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json(importResult, {
        status: 201,
      }),
    );

    const result = await uploadTranscriptFile("project-test", txt(validContent), fetcher);

    expect(result).toEqual(importResult);

    expect(fetcher).toHaveBeenCalledTimes(1);

    expect(fetcher).toHaveBeenCalledWith(
      "/api/projects/project-test/imports",
      expect.objectContaining({
        method: "POST",
        body: expect.any(FormData),
      }),
    );

    const request = fetcher.mock.calls[0]?.[1];

    expect(request?.body).toBeInstanceOf(FormData);

    const body = request?.body as FormData;

    expect(body.get("file")).toBeInstanceOf(File);
  });

  it("API 尚未實作時顯示 501 提示", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "NOT_IMPLEMENTED",
            message: "尚未實作",
          },
        },
        { status: 501 },
      ),
    );

    await expect(uploadTranscriptFile("project-test", txt(validContent), fetcher)).rejects.toThrow(
      "正式匯入 API 尚未完成",
    );
  });

  it("未登入時顯示後端錯誤", async () => {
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

    await expect(uploadTranscriptFile("project-test", txt(validContent), fetcher)).rejects.toThrow(
      "請先登入",
    );
  });

  it("後端解析錯誤時顯示行號", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "TRANSCRIPT_INVALID",
            message: "逐字稿格式錯誤",
            details: {
              line: 4,
              reason: "NO_MESSAGE_BEFORE_LINE",
              content: "錯誤內容",
            },
          },
        },
        { status: 422 },
      ),
    );

    await expect(uploadTranscriptFile("project-test", txt(validContent), fetcher)).rejects.toThrow(
      "第 4 行",
    );
  });

  it("拒絕不符合 ImportResult 的成功回應", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ success: true }, { status: 200 }));

    await expect(uploadTranscriptFile("project-test", txt(validContent), fetcher)).rejects.toThrow(
      "不符合資料格式",
    );
  });

  it("網路失敗時顯示錯誤", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("Network error"));

    await expect(uploadTranscriptFile("project-test", txt(validContent), fetcher)).rejects.toThrow(
      "網路連線失敗",
    );
  });

  it("伺服器回傳非 JSON 時顯示錯誤", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response("Internal server error", {
        status: 500,
      }),
    );

    await expect(uploadTranscriptFile("project-test", txt(validContent), fetcher)).rejects.toThrow(
      "伺服器回傳格式不正確",
    );
  });

  it("無效檔案不會發送 API 請求", async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(
      uploadTranscriptFile("project-test", txt(validContent, "invalid.pdf"), fetcher),
    ).rejects.toThrow(".txt");

    expect(fetcher).not.toHaveBeenCalled();
  });
});
