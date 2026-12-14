// C: D calls this only from the trusted scheduler, never from a public endpoint.
import "server-only";
import { z } from "zod";
import { publicEnv } from "@/lib/env";
import type { createAdminClient } from "@/lib/supabase/admin";

const Claim = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("claimed"), leaseToken: z.uuid(), simulated: z.boolean(),
    payload: z.object({ from: z.string(), to: z.array(z.email()), subject: z.string(), text: z.string() }) }),
  z.object({ outcome: z.enum(["missing", "already_sent", "not_due", "not_configured", "busy", "retry_later", "manual_review"]) }),
]);

export function taEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.TA_EMAIL_FROM?.trim() && publicEnv.siteUrl().startsWith("https://"));
}

export async function notifyWeek3Ta(db: ReturnType<typeof createAdminClient>, eventId: string) {
  const key = process.env.RESEND_API_KEY;
  const sender = process.env.TA_EMAIL_FROM;
  // A missing key/sender cannot create a new send job. 12/13 (D): test projects send real email too.
  const site = publicEnv.siteUrl();
  const configured = taEmailConfigured();
  if (!configured) return "not_configured" as const;
  const result = await db.rpc("claim_week3_ta_email", {
    p_event_id: eventId, p_sender: configured ? (sender ?? "") : "", p_site_url: site,
  });
  if (result.error) throw result.error;
  const claim = Claim.parse(result.data);
  if (claim.outcome !== "claimed") return claim.outcome;

  let providerId = "";
  let failure = "";
  if (claim.simulated || !key || !configured) {
    failure = "EMAIL_NOT_CONFIGURED";
  } else {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json",
          "Idempotency-Key": `g4-ta-event/${eventId}` },
        body: JSON.stringify(claim.payload), signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) failure = `EMAIL_HTTP_${response.status}`;
      else providerId = z.object({ id: z.string().min(1) }).parse(await response.json()).id;
    } catch {
      // Do not log provider bodies or secrets; a timeout may still have sent the email.
      failure = "EMAIL_TRANSPORT_FAILED";
    }
  }
  const finished = await db.rpc("finish_week3_ta_email", {
    p_event_id: eventId, p_lease_token: claim.leaseToken,
    p_success: !!providerId, p_provider_id: providerId, p_error: failure,
  });
  if (finished.error) throw finished.error;
  if (!finished.data) return "lease_lost" as const;
  return providerId ? "sent" : "failed";
}
