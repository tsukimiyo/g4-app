import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notifyWeek3Ta, taEmailConfigured } from "@/lib/notifications/ta-email";

const smtp = vi.hoisted(() => ({ sendMail: vi.fn(), close: vi.fn(), createTransport: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: smtp.createTransport } }));

const eventId = "00000000-0000-4000-8000-000000000001";
const leaseToken = "00000000-0000-4000-8000-000000000002";
const sender = "sender@example.com";
const to = ["ta@example.com"];

function fixture(attempts = 1, lastError: string | null = null, outcome = "claimed", fromAddress = sender, loseLease = false) {
  const claim = { outcome, leaseToken, simulated: false,
    payload: { from: fromAddress, to, subject: "Notice", text: "Event link" } };
  const rpc = vi.fn().mockResolvedValueOnce({ data: claim, error: null })
    .mockResolvedValue({ data: true, error: null });
  const updates = vi.fn();
  function chain(data: unknown) {
    const q = { eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data, error: null }) };
    q.eq.mockReturnValue(q);
    q.select.mockReturnValue(q);
    return q;
  }
  const from = vi.fn(() => ({
    select: vi.fn(() => chain({ attempts, last_error: lastError })),
    update: (value: unknown) => { updates(value); return chain(loseLease ? null : { event_id: eventId }); },
  }));
  const db = { rpc, from } as unknown as Parameters<typeof notifyWeek3Ta>[0];
  return { db, rpc, updates };
}

beforeEach(() => {
  vi.stubEnv("GMAIL_SMTP_USER", sender);
  vi.stubEnv("GMAIL_APP_PASSWORD", "fake-app-password");
  vi.stubEnv("TA_EMAIL_FROM", sender);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com");
  smtp.sendMail.mockReset();
  smtp.close.mockReset();
  smtp.createTransport.mockReset().mockReturnValue({ sendMail: smtp.sendMail, close: smtp.close });
});
afterEach(() => vi.unstubAllEnvs());

describe("TA Gmail SMTP", () => {
  it("does not claim work if SMTP is not configured", async () => {
    vi.stubEnv("GMAIL_APP_PASSWORD", "");
    const { db, rpc } = fixture();
    expect(await notifyWeek3Ta(db, eventId)).toBe("not_configured");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("reports configured status through the existing exported function", () => {
    expect(taEmailConfigured()).toBe(true);
    vi.stubEnv("TA_EMAIL_FROM", "other@example.com");
    expect(taEmailConfigured()).toBe(false);
    vi.stubEnv("TA_EMAIL_FROM", sender);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    expect(taEmailConfigured()).toBe(false);
  });
  it("does not send with a frozen mismatched sender", async () => {
    const { db, updates } = fixture(
  2, "EMAIL_HTTP_403", "claimed", "other@example.com"
);
    expect(await notifyWeek3Ta(db, eventId)).toBe("manual_review");
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ last_error: "EMAIL_SMTP_PAYLOAD_MISMATCH" }));
    expect(smtp.sendMail).not.toHaveBeenCalled();
  });
  it("does not send if the lease is lost before arming", async () => {
    const { db } = fixture(1, null, "claimed", sender, true);
    expect(await notifyWeek3Ta(db, eventId)).toBe("lease_lost");
    expect(smtp.sendMail).not.toHaveBeenCalled();
  });
  it("does not send when the claim is busy", async () => {
    const { db } = fixture(1, null, "busy");
    expect(await notifyWeek3Ta(db, eventId)).toBe("busy");
    expect(smtp.sendMail).not.toHaveBeenCalled();
  });
  it("arms a durable marker before sending and finishes only on SMTP acceptance", async () => {
    const { db, rpc, updates } = fixture();
    smtp.sendMail.mockImplementation(async () => {
      expect(updates).toHaveBeenCalledWith({ last_error: "EMAIL_SMTP_IN_FLIGHT" });
      return { accepted: to, rejected: [], messageId: "<test@example.com>" };
    });
    expect(await notifyWeek3Ta(db, eventId)).toBe("sent");
    expect(smtp.createTransport).toHaveBeenCalledWith(expect.objectContaining({ host: "smtp.gmail.com", port: 465, secure: true }));
    expect(rpc).toHaveBeenLastCalledWith("finish_week3_ta_email", expect.objectContaining({ p_success: true, p_provider_id: "smtp:<test@example.com>" }));
  });
  it("permits retry after the previous Resend 403 rejection", async () => {
    const { db } = fixture(2, "EMAIL_HTTP_403");
    smtp.sendMail.mockResolvedValue({ accepted: to, rejected: [], messageId: "<test@example.com>" });
    expect(await notifyWeek3Ta(db, eventId)).toBe("sent");
  });
  it("uses the existing retry RPC for an explicit temporary SMTP rejection", async () => {
    const { db, rpc } = fixture();
    smtp.sendMail.mockRejectedValue({ responseCode: 451, command: "DATA" });
    expect(await notifyWeek3Ta(db, eventId)).toBe("failed");
    expect(rpc).toHaveBeenLastCalledWith("finish_week3_ta_email", expect.objectContaining({ p_success: false, p_error: "EMAIL_SMTP_451" }));
  });
  it.each(["EMAIL_SMTP_IN_FLIGHT", "EMAIL_TRANSPORT_FAILED", null])("does not resend an ambiguous previous attempt: %s", async (lastError) => {
    const { db, updates } = fixture(2, lastError);
    expect(await notifyWeek3Ta(db, eventId)).toBe("manual_review");
    expect(smtp.sendMail).not.toHaveBeenCalled();
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ state: "manual_review", lease_token: null, lease_until: null }));
  });
  it.each([{ responseCode: 535 }, { responseCode: 451 }, new Error("timeout")])("stops automatic retries for a permanent or ambiguous failure", async (err) => {
    const { db, rpc, updates } = fixture();
    smtp.sendMail.mockRejectedValue(err);
    expect(await notifyWeek3Ta(db, eventId)).toBe("manual_review");
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ state: "manual_review" }));
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("does not retry partial or uncertain acceptance", async () => {
    const { db, updates } = fixture();
    smtp.sendMail.mockResolvedValue({ accepted: [], rejected: to, messageId: "<test@example.com>" });
    expect(await notifyWeek3Ta(db, eventId)).toBe("manual_review");
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ last_error: "EMAIL_SMTP_PARTIAL_OR_UNCERTAIN" }));
  });
});
