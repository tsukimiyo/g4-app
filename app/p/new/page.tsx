import { loadCurrentProfile } from "@/lib/auth/current-profile";
import { MOCK_MODE } from "@/lib/mock-mode";
import { mockMe } from "@/lib/mock-week2";
import { createClient } from "@/lib/supabase/server";
import { NewProjectForm } from "./NewProjectForm";

// owner：B。顯示名稱預填個人資料的名字，可以改
export default async function Page() {
  const me = MOCK_MODE ? mockMe : await loadCurrentProfile(await createClient());
  return <NewProjectForm displayName={me?.displayName ?? ""} />;
}
