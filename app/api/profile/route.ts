// PUT — save the current user's own profile. owner: C | spec-changes #33
import { requireUser } from "@/lib/api/auth";
import { handle, json, parseBody } from "@/lib/api/http";
import { Profile, SaveProfileInput } from "@/lib/schemas/week2";
import { createAdminClient } from "@/lib/supabase/admin";

export const PUT = handle(async (req: Request) => {
  const user = await requireUser();
  const input = await parseBody(req, SaveProfileInput);
  const { data, error } = await createAdminClient().from("profiles").upsert({
    user_id: user.id, display_name: input.displayName, avatar_color: input.avatarColor,
  }, { onConflict: "user_id" }).select("*").single();
  if (error) throw error;
  // 12/19：名字改成真實姓名，會顯示在貢獻表上 → 已加入的專題一起改
  const members = await createAdminClient()
    .from("members")
    .update({ display_name: input.displayName })
    .eq("user_id", user.id);
  if (members.error) throw members.error;
  return json({ profile: Profile.parse({ userId: data.user_id, displayName: data.display_name,
    avatarColor: data.avatar_color, createdAt: data.created_at, updatedAt: data.updated_at }) });
});
