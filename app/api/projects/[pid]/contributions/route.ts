import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { Contribution, ContributionCounts, ContributionsResponse } from "@/lib/schemas/week3-contributions";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  await requireMember(pid);
  const db = createAdminClient();
  const counts = await db.rpc("week3_contribution_counts", { p_project_id: pid });
  if (counts.error) throw counts.error;
  const members = ContributionCounts.array().parse(counts.data);
  const entries: ReturnType<typeof Contribution.parse>[] = [];
  // Stable order + paging, rather than silently truncating at PostgREST's row cap.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from("contributions")
      .select("id,member_id,kind,content,task_id,event_id,created_at")
      .eq("project_id", pid).order("created_at").order("id").range(offset, offset + 499);
    if (error) throw error;
    for (const row of data) entries.push(Contribution.parse({
      id: row.id, memberId: row.member_id, kind: row.kind, content: row.content,
      taskId: row.task_id, eventId: row.event_id, createdAt: row.created_at,
    }));
    if (data.length < 500) break;
  }
  return json(ContributionsResponse.parse({ members: members.map(member => ({
    ...member, contributions: entries.filter(entry => entry.memberId === member.memberId),
  })) }));
});
