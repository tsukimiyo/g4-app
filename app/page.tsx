import { redirect } from "next/navigation";
import { Banner } from "@/components/ui";
import { loadCurrentProfile } from "@/lib/auth/current-profile";
import { MOCK_MODE } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/server";
import { WelcomeView } from "./WelcomeView";

// owner：B（W2）。沒登入 → 登入前首頁；已登入 → 任務一覽（專題一覽在 /projects）
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ mock?: string | string[] }>;
}) {
  if (MOCK_MODE) {
    const { mock } = await searchParams;
    if (mock === "welcome") return <WelcomeView />;
    redirect("/tasks");
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return (
      <WelcomeView
        notice={
          <Banner tone="warn" title="尚未設定 Supabase">
            請照 docs/setup.md 建立 .env.local，才能登入與讀取專題。
          </Banner>
        }
      />
    );
  }

  const profile = await loadCurrentProfile(await createClient());
  if (!profile) return <WelcomeView />;
  if (profile.needsSetup) redirect("/profile");
  redirect("/tasks");
}
