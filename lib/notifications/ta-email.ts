// C: D calls this only from the trusted scheduler, never from a public endpoint.
import "server-only";
import { z } from "zod";
import { gmailSmtpConfig, sendGmailSmtp } from "@/lib/notifications/gmail-smtp";
import type { createAdminClient } from "@/lib/supabase/admin";

// Keep the existing API used by coordination and contribution flows.
export { taEmailConfigured } from "@/lib/notifications/gmail-smtp";

type Db = ReturnType<typeof createAdminClient>;
const IN_FLIGHT = "EMAIL_SMTP_IN_FLIGHT";
const Claim = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("claimed"), leaseToken: z.uuid(), simulated: z.boolean(),
    payload: z.object({ from: z.string(), to: z.array(z.email()), subject: z.string(), text: z.string() }) }),
  z.object({ outcome: z.enum(["missing", "already_sent", "not_due", "not_configured", "busy", "retry_later", "manual_review"]) }),
]);

function canSend(attempts: number, lastError: string | null) {
  if (lastError === null) return attempts === 1;
  // Explicit old Resend rejections can be retried with the new transport.
  // SMTP 4xx errors are stored by this module only after explicit rejection.
  return /^(?:EMAIL_SMTP_4\d\d|EMAIL_HTTP_(?:400|401|403|422|429)|EMAIL_NOT_CONFIGURED)$/.test(lastError);
}

export async function notifyWeek3Ta(db: Db, eventId: string) {
  const config = gmailSmtpConfig();
  if (!config) return "not_configured" as const;
  const result = await db.rpc("claim_week3_ta_email", {
    p_event_id: eventId, p_sender: config.sender, p_site_url: config.site,
  });
  if (result.error) throw result.error;
  const claim = Claim.parse(result.data);
  if (claim.outcome !== "claimed") return claim.outcome;

  // Only the current lease holder can arm a send or mark a job for review.
  const leased = () => db.from("week3_ta_email_jobs");
  const job = await leased().select("attempts,last_error")
    .eq("event_id", eventId).eq("state", "sending").eq("lease_token", claim.leaseToken).maybeSingle();
  if (job.error) throw job.error;
  if (!job.data) return "lease_lost" as const;

  const manualReview = async (reason: string) => {
    const updated = await leased().update({
      state: "manual_review", last_error: reason, lease_token: null, lease_until: null,
    }).eq("event_id", eventId).eq("state", "sending").eq("lease_token", claim.leaseToken)
      .select("event_id").maybeSingle();
    if (updated.error) throw updated.error;
    return updated.data ? "manual_review" as const : "lease_lost" as const;
  };

  if (!canSend(job.data.attempts, job.data.last_error)) {
    return manualReview("EMAIL_PREVIOUS_DELIVERY_UNCERTAIN");
  }
  if (claim.simulated || !claim.payload.to.length ||
      claim.payload.from.trim().toLowerCase() !== config.sender.toLowerCase()) {
    return manualReview("EMAIL_SMTP_PAYLOAD_MISMATCH");
  }

  // Persist before contacting Gmail: after a crash/expired lease, the next
  // claimant must not automatically send again (SMTP has no idempotency key).
  const armed = await leased().update({ last_error: IN_FLIGHT })
    .eq("event_id", eventId).eq("state", "sending").eq("lease_token", claim.leaseToken)
    .select("event_id").maybeSingle();
  if (armed.error) throw armed.error;
  if (!armed.data) return "lease_lost" as const;

  const delivery = await sendGmailSmtp(config, claim.payload, `g4-ta-event.${eventId}`);
  if (delivery.kind === "manual_review") return manualReview(delivery.error);

  // Keep the latest RPC: it atomically marks successful delivery and notifies
  // project members, or schedules a five-minute retry after explicit rejection.
  const finished = await db.rpc("finish_week3_ta_email", {
    p_event_id: eventId, p_lease_token: claim.leaseToken,
    p_success: delivery.kind === "sent",
    p_provider_id: delivery.kind === "sent" ? delivery.providerId : "",
    p_error: delivery.kind === "sent" ? "" : delivery.error,
  });
  if (finished.error) throw finished.error;
  if (!finished.data) return "lease_lost" as const;
  return delivery.kind === "sent" ? "sent" : "failed";
}
