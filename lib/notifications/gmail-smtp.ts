// Server-only transport shared by event and contribution notifications.
import "server-only";
import nodemailer from "nodemailer";
import { z } from "zod";
import { publicEnv } from "@/lib/env";

export function gmailSmtpConfig() {
  const user = process.env.GMAIL_SMTP_USER?.trim() ?? "";
  const password = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "") ?? "";
  const sender = process.env.TA_EMAIL_FROM?.trim() || user;
  const site = publicEnv.siteUrl();
  if (!z.email().safeParse(user).success || !password ||
      sender.toLowerCase() !== user.toLowerCase()) return null;
  try {
    const url = new URL(site);
    if (url.protocol !== "https:") return null;
    return { user, password, sender, site, messageDomain: url.hostname };
  } catch {
    return null;
  }
}

export function taEmailConfigured(): boolean {
  return gmailSmtpConfig() !== null;
}

type Config = NonNullable<ReturnType<typeof gmailSmtpConfig>>;
type Message = {
  from: string;
  to: string[];
  subject: string;
  text: string;
  /** 12/19：期末貢獻表與互評用一個 PNG 附件寄出 */
  attachments?: { filename: string; content: string | Buffer; contentType: string }[];
};
type SendResult =
  | { kind: "sent"; providerId: string }
  | { kind: "retry" | "manual_review"; error: string };

// Only retry an explicit negative SMTP reply during a known pre-acceptance
// command. A network failure or a partial acceptance is not proof of non-delivery.
function classifyFailure(error: unknown): SendResult {
  const parsed = z.object({
    responseCode: z.number().int().min(400).max(599),
    command: z.string().optional(),
  }).safeParse(error);
  if (!parsed.success) return { kind: "manual_review", error: "EMAIL_SMTP_DELIVERY_UNCERTAIN" };
  const { responseCode, command } = parsed.data;
  const knownCommand = /^(CONN|EHLO|HELO|STARTTLS|AUTH(?: .*)?|MAIL FROM|RCPT TO|DATA)$/i.test(command ?? "");
  return {
    kind: responseCode < 500 && knownCommand ? "retry" : "manual_review",
    error: `EMAIL_SMTP_${responseCode}`,
  };
}

export async function sendGmailSmtp(config: Config, message: Message, messageKey: string): Promise<SendResult> {
  if (!message.to.length || message.from.trim().toLowerCase() !== config.sender.toLowerCase()) {
    return { kind: "manual_review", error: "EMAIL_SMTP_PAYLOAD_MISMATCH" };
  }
  try {
    const transport = nodemailer.createTransport({
      host: "smtp.gmail.com", port: 465, secure: true,
      auth: { user: config.user, pass: config.password },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
      pool: false,
    });
    // Non-pooled SMTP connections are closed after the send by Nodemailer.
    const info = await transport.sendMail({
      ...message,
      from: config.sender,
      // A stable tracking ID is NOT a provider idempotency guarantee.
      messageId: `<${messageKey}@${config.messageDomain}>`,
    });
    if (!info.messageId || info.accepted.length !== message.to.length || info.rejected.length) {
      return { kind: "manual_review", error: "EMAIL_SMTP_PARTIAL_OR_UNCERTAIN" };
    }
    return { kind: "sent", providerId: `smtp:${info.messageId}` };
  } catch (error: unknown) {
    // Never log raw provider errors, message contents or credentials.
    return classifyFailure(error);
  }
}
