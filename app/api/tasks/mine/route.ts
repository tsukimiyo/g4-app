// owner: C | Cross-project active tasks for the logged-in assignee.
import { requireUser } from "@/lib/api/auth";
import { handle, json } from "@/lib/api/http";
import { MyTasksResult } from "@/lib/schemas/week2-chat";
import { createClient } from "@/lib/supabase/server";

export const GET = handle(async () => {
  await requireUser();
  const db = await createClient();
  const { data, error } = await db.rpc("list_week2_my_tasks");
  if (error) throw error;
  return json(MyTasksResult.parse({ tasks: data }));
});
