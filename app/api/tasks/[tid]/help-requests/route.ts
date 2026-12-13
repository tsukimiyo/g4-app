// POST /api/tasks/[tid]/help-requests — owner: C
import { requireMember, requireUser } from "@/lib/api/auth";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { id } from "@/lib/schemas/common";
import { CreateHelpInput } from "@/lib/schemas/week3-help";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { helpRpcError, mapHelpMutation } from "@/app/api/help-requests/_shared";

export const POST = handle(async (req: Request, ctx: Ctx<"tid">) => {
  const user = await requireUser();
  const tid = id.parse((await ctx.params).tid);
  const input = await parseBody(req, CreateHelpInput);
  const db = await createClient();
  const { data: task, error: readError } = await db.from("tasks").select("project_id").eq("id", tid).maybeSingle();
  if (readError) throw readError;
  if (!task) throw new ApiError(404, "TASK_NOT_FOUND", "找不到這項任務");
  const { member } = await requireMember(task.project_id, user);
  const { data, error } = await createAdminClient().rpc("create_week3_help", {
    p_task_id: tid, p_member_id: member.id, p_content: input.content,
  });
  if (error) helpRpcError(error);
  return json(mapHelpMutation(data), 200);
});
