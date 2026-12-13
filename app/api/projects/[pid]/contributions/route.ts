// owner: C | 貢獻紀錄（D 12/13：讀取搬到 lib/contrib/review.ts 的 loadContributionMembers，期末貢獻表確認共用）
import { requireMember } from "@/lib/api/auth";
import { handle, json, type Ctx } from "@/lib/api/http";
import { loadContributionMembers } from "@/lib/contrib/review";
import { id } from "@/lib/schemas/common";
import { ContributionsResponse } from "@/lib/schemas/week3-contributions";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = handle(async (_req: Request, ctx: Ctx<"pid">) => {
  const pid = id.parse((await ctx.params).pid);
  await requireMember(pid);
  const members = await loadContributionMembers(createAdminClient(), pid);
  return json(ContributionsResponse.parse({ members }));
});
