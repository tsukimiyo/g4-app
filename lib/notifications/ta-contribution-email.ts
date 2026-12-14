// 貢獻表過半確認後，把助教查看頁的連結寄給助教。owner：D（與協調事件共用 Gmail SMTP）
// 一版只會確認成功一次，所以一版寄一封。沒有排程重試：失敗就請組員自己複製連結寄出。
import "server-only";
import { gmailSmtpConfig, sendGmailSmtp } from "@/lib/notifications/gmail-smtp";
import type { TaContributionEmail } from "@/lib/schemas/week3-contribution-review";
import { taPath } from "@/lib/ta/link";

export async function emailTaContribution(
  project: { id: string; title: string; team_name: string; ta_emails: string[]; is_test: boolean },
  version: number,
): Promise<TaContributionEmail> {
  if (project.ta_emails.length === 0) return "no_ta";
  const config = gmailSmtpConfig();
  if (!config) return "not_configured";
  try {
    const result = await sendGmailSmtp(config, {
      from: config.sender,
      to: project.ta_emails,
      subject: `[G4] 期末貢獻表${project.is_test ? "（測試專題）" : ""}`,
      text: [
        "助教您好：",
        `組別：${project.team_name}`,
        `專題：${project.title}`,
        `全組已過半確認期末貢獻表（第 ${version} 版）。`,
        `查看貢獻表（不用登入）：${config.site.replace(/\/+$/, "")}${taPath(project.id)}`,
      ].join("\n"),
    }, `g4-ta-contribution.${project.id}.${version}`);
    return result.kind === "sent" ? "sent" : "failed";
  } catch {
    // 不記錄內容，避免把連結或金鑰寫進 log；沒有自動重試。
    return "failed";
  }
}
