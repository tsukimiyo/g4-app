// 期末貢獻表與互評寄給助教（12/19 組上決議：一個專題只寄一封，內容放 HTML 附件）。owner：D（與協調事件共用 Gmail SMTP）
// 寄信的時機與只寄一次由 lib/contrib/final-review.ts 負責（資料庫 closed_at 搶到的那次才會寄）。
// 沒有排程重試：失敗就請組員從貢獻表頁複製助教連結自己寄。
import "server-only";
import { gmailSmtpConfig, sendGmailSmtp } from "@/lib/notifications/gmail-smtp";
import type { TaContributionEmail } from "@/lib/schemas/week3-contribution-review";
import { taPath } from "@/lib/ta/link";

export async function emailTaFinalReport(
  project: { id: string; title: string; team_name: string; ta_emails: string[]; is_test: boolean },
  report: { html: string; summary: string },
): Promise<TaContributionEmail> {
  if (project.ta_emails.length === 0) return "no_ta";
  const config = gmailSmtpConfig();
  if (!config) return "not_configured";
  try {
    const result = await sendGmailSmtp(
      config,
      {
        from: config.sender,
        to: project.ta_emails,
        subject: `[G4] 期末貢獻表與互評${project.is_test ? "（測試專題）" : ""}`,
        text: [
          "助教您好：",
          `組別：${project.team_name}`,
          `專題：${project.title}`,
          report.summary,
          "期末貢獻表與組員互評在附件（用瀏覽器開啟）。互評只有助教看得到，組員彼此看不到。",
          `貢獻表網頁版（不用登入，不含互評）：${config.site.replace(/\/+$/, "")}${taPath(project.id)}`,
        ].join("\n"),
        attachments: [
          { filename: "期末貢獻表與互評.html", content: report.html, contentType: "text/html; charset=utf-8" },
        ],
      },
      `g4-ta-final.${project.id}`,
    );
    return result.kind === "sent" ? "sent" : "failed";
  } catch {
    // 不記錄內容，避免把連結或金鑰寫進 log；沒有自動重試。
    return "failed";
  }
}
