import { redirect } from "next/navigation";
import { HomeShell } from "@/components/nav/HomeShell";
import { loadCurrentProfile } from "@/lib/auth/current-profile";
import { MOCK_MODE } from "@/lib/mock-mode";
import { loadMockProfile } from "@/lib/mock-profile";
import { createClient } from "@/lib/supabase/server";
import { TaskList } from "./TaskList";

// owner：B（W2）。任務一覽：我在所有專題裡負責的任務
export default async function Page() {
  if (MOCK_MODE) {
    return (
      <HomeShell tab="tasks" me={await loadMockProfile()}>
        <TaskList />
      </HomeShell>
    );
  }
  const profile = await loadCurrentProfile(await createClient());
  if (!profile) redirect("/login?next=/tasks");
  return (
    <HomeShell tab="tasks" me={profile}>
      <TaskList />
    </HomeShell>
  );
}
