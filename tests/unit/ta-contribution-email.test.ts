// owner：D。助教連結的簽章、寄出的內容與各種結果（不真的寄信）
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { emailTaContribution } from "@/lib/notifications/ta-contribution-email";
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
const send = vi.fn();

beforeEach(() => {
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret");
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("TA_EMAIL_FROM", "g4@example.com");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://g4.example.com/");
  vi.stubGlobal("fetch", send.mockReset().mockResolvedValue(new Response("{}")));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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

describe("emailTaContribution", () => {
  it("寄給助教，內文有可以打開的連結，同一版用同一個 key", async () => {
    expect(await emailTaContribution(project, 2)).toBe("sent");
    const init = send.mock.calls[0]![1];
    const body = JSON.parse(init.body);
    expect(init.headers["Idempotency-Key"]).toBe(`g4-ta-contribution/${PID}/2`);
    expect(body.to).toEqual(["ta@example.com"]);
    expect(body.subject).toContain("（測試專題）");
    expect(body.text).toContain(`https://g4.example.com${taPath(PID)}`);
  });
  it("沒有助教信箱、沒設定寄信就不呼叫", async () => {
    expect(await emailTaContribution({ ...project, ta_emails: [] }, 2)).toBe("no_ta");
    vi.stubEnv("RESEND_API_KEY", "");
    expect(await emailTaContribution(project, 2)).toBe("not_configured");
    expect(send).not.toHaveBeenCalled();
  });
  it("服務回錯誤或連不上 = failed，不丟例外", async () => {
    send.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    expect(await emailTaContribution(project, 2)).toBe("failed");
    send.mockRejectedValueOnce(new Error("offline"));
    expect(await emailTaContribution(project, 2)).toBe("failed");
  });
});
