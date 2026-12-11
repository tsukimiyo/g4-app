import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { createAdminClient } from "@/lib/supabase/admin";
import { eventDto } from "./_shared";
export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  await requireMember(pid);
  const { data, error } = await createAdminClient().from("events").select("*").eq("project_id", pid).order("started_at", { ascending: false });
  if (error) throw error;
  return json({ events: data.map(eventDto) });
});
