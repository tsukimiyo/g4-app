import { loadCurrentProfile } from "@/lib/auth/current-profile";
import { MOCK_MODE } from "@/lib/mock-mode";
import { mockMe } from "@/lib/mock-week2";
import { createClient } from "@/lib/supabase/server";
import { JoinForm } from "./JoinForm";

// owner：B。沒登入時由 proxy 導到 /login?next=/join/<code>；顯示名稱預填個人資料的名字，可以改
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const me = MOCK_MODE ? mockMe : await loadCurrentProfile(await createClient());
  return <JoinForm code={decodeURIComponent(code)} initialName={me?.displayName ?? ""} />;
}
