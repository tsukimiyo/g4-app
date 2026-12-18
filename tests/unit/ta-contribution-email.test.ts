// owner：D。助教連結的簽章、寄出的內容與各種結果（不真的寄信）。12/19：改成期末貢獻表＋互評一封信
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const smtp = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail: smtp.send }) } }));

import { emailTaFinalReport } from "@/lib/notifications/ta-contribution-email";
import { projectIdFromTaToken, taPath } from "@/lib/ta/link";

const PID = "6f1c2a0e-3b4d-4e5f-8a6b-7c8d9e0f1a2b";
const OTHER = "0b7e4c1d-2f3a-4b5c-9d6e-1f2a3b4c5d6e";
const project = {
  id: PID,
  title: "貢獻表測試",
  team_name: "第 4 組",
  ta_emails: ["ta@example.com"],
  is_test: true,
};
const send = smtp.send;
const report = {
  png: Buffer.from("png"),
  text: "【期末貢獻表】\n王小明",
  summary: "全組同意過半確認了貢獻表。",
};

beforeEach(() => {
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret");
  vi.stubEnv("GMAIL_SMTP_USER", "g4@example.com");
  vi.stubEnv("GMAIL_APP_PASSWORD", "test-app-password");
  vi.stubEnv("TA_EMAIL_FROM", "g4@example.com");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://g4.example.com/");
  send.mockReset().mockResolvedValue({ accepted: project.ta_emails, rejected: [], messageId: "<test@example.com>" });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("助教連結", () => {
  const token = () => taPath(PID).slice("/ta/".length);
  it("自己產生的連結有效", () => expect(projectIdFromTaToken(token())).toBe(PID));
  it("換成別的專題、改過簽章、格式不對都無效", () => {
    const signature = token().split(".")[1]!;
    for (const bad of [`${OTHER}.${signature}`, `${PID}.x`, PID, "", `${token()}.x`])
      expect(projectIdFromTaToken(bad)).toBeNull();
  });
});

describe("emailTaFinalReport", () => {
  it("寄給助教：一個 PNG 附件，內文有網頁版連結，同一個專題用同一個 Message-ID", async () => {
    expect(await emailTaFinalReport(project, report)).toBe("sent");
    const body = send.mock.calls[0]![0];
    expect(body.messageId).toBe(`<g4-ta-final.${PID}@g4.example.com>`);
    expect(body.attachments).toEqual([
      {
        filename: "期末貢獻表與互評.png",
        content: report.png,
        contentType: "image/png",
      },
    ]);
    expect(body.text).not.toContain(report.text);
    expect(body.text).toContain(report.summary);
    expect(body.to).toEqual(["ta@example.com"]);
    expect(body.subject).toContain("（測試專題）");
    expect(body.text).toContain(`https://g4.example.com${taPath(PID)}`);
  });
  it("圖片畫不出來：沒有附件，純文字版放進內文", async () => {
    expect(await emailTaFinalReport(project, { ...report, png: null })).toBe("sent");
    const body = send.mock.calls[0]![0];
    expect(body.attachments).toEqual([]);
    expect(body.text).toContain(report.text);
  });
  it("沒有助教信箱、沒設定寄信就不呼叫", async () => {
    expect(await emailTaFinalReport({ ...project, ta_emails: [] }, report)).toBe("no_ta");
    vi.stubEnv("GMAIL_APP_PASSWORD", "");
    expect(await emailTaFinalReport(project, report)).toBe("not_configured");
    expect(send).not.toHaveBeenCalled();
  });
  it("服務回錯誤或連不上 = failed，不丟例外", async () => {
    send.mockRejectedValueOnce({ responseCode: 550, command: "RCPT TO" });
    expect(await emailTaFinalReport(project, report)).toBe("failed");
    send.mockResolvedValueOnce({ accepted: [], rejected: project.ta_emails, messageId: "<test@example.com>" });
    expect(await emailTaFinalReport(project, report)).toBe("failed");
    send.mockRejectedValueOnce(new Error("offline"));
    expect(await emailTaFinalReport(project, report)).toBe("failed");
  });
});
